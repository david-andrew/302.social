#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Temporary encrypted device inboxes. Run on loopback behind an HTTPS proxy."""
import argparse
import base64
import hashlib
import http.server
import json
import math
import os
from pathlib import Path
import re
import shutil
import struct
import tempfile
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass


ROUTE = "/302-sync/v1/box"
HEALTH = "/302-sync/health"
MIB = 1024 * 1024
MAX_BODY = 25 * MIB + 228  # LLAP maxInboxBytes
MAX_BOXES = 1024
TTL = 7 * 24 * 60 * 60
CHUNK = 64 * 1024
ONLINE_TTL = 35
MAX_ONLINE = 4096
HEADER = struct.Struct("!4sQ32sB32s")
WAITING, SAVED, FULL_COPY = range(3)
MAGIC = b"302A"


def encode(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def decode(token):
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        return None
    value = base64.urlsafe_b64decode(token + "=")
    return value if encode(value) == token else None


@dataclass(frozen=True)
class Box:
    until: int
    digest: bytes
    state: int
    proof: bytes
    size: int

    @property
    def tag(self):
        return '"' + encode(self.digest) + '"'

    def header(self):
        return HEADER.pack(MAGIC, self.until, self.digest, self.state, self.proof)


class Refused(Exception):
    def __init__(self, status, retry=0):
        self.status = status
        self.retry = retry


class Bucket:
    def __init__(self, burst, per_second):
        self.credit = self.burst = burst
        self.per_second = per_second
        self.last = time.monotonic()

    def wait(self, amount):
        now = time.monotonic()
        self.credit = min(self.burst, self.credit + (now - self.last) * self.per_second)
        self.last = now
        return max(0, math.ceil((amount - self.credit) / self.per_second))


class Store:
    def __init__(self, root, capacity=192 * MIB, reserve=1024 * MIB):
        self.root = Path(root)
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.capacity, self.reserve = capacity, reserve
        self.lock = threading.Lock()
        self.used = 0
        self.rows = {}
        self.clients = OrderedDict()
        self.online = OrderedDict()
        self.requests = Bucket(180, 8)
        self.traffic = Bucket(96 * MIB, 20 * 1024)
        self.busy_until = self.next_sweep = 0
        for path in self.root.iterdir():
            if path.is_symlink() or not path.is_file():
                continue
            if re.fullmatch(r"pending-[a-z0-9_]{8}", path.name):
                path.unlink(missing_ok=True)
            if not re.fullmatch(r"box-[a-f0-9]{64}", path.name):
                continue
            with path.open("rb") as f:
                magic, until, digest, state, proof = HEADER.unpack(f.read(HEADER.size))
                size = os.fstat(f.fileno()).st_size - HEADER.size
            if (magic != MAGIC or state not in (WAITING, SAVED, FULL_COPY)
                    or not 0 <= size <= MAX_BODY or (state == WAITING) != bool(size)):
                raise ValueError("Unrecognized inbox storage format")
            self.rows[path.name] = Box(until, digest, state, proof, size)
            self.used += size
        self.sweep()

    def expire_online(self, now):
        while self.online and next(iter(self.online.values()))[0] <= now:
            self.online.popitem(last=False)

    def presence(self, token, value):
        # Publish only an opaque, short-lived proof. Never use this to
        # authorize a read or write, or change a box's tag or lifetime.
        parts = value.split(".")
        with self.lock:
            now = time.monotonic()
            self.expire_online(now)
            if (len(parts) == 3 and decode(parts[0]) and re.fullmatch(r"[0-9]{13}", parts[1])
                    and re.fullmatch(r"[A-Za-z0-9_-]{86}", parts[2])):
                target, stamp, signature = parts
                self.online[target] = (now + ONLINE_TTL, stamp + "." + signature)
                self.online.move_to_end(target)
                if len(self.online) > MAX_ONLINE:
                    self.online.popitem(last=False)
            # Reading a peer's status never requires publishing your own.
            key = encode(hashlib.sha256(token).digest())
            return self.online[key][1] if key in self.online else "v1"

    def sweep(self):
        with self.lock:
            self.expire_online(time.monotonic())
        now = time.time()
        if now < self.next_sweep:
            return
        with self.lock:
            for name in list(self.rows):
                self.current(name)
            self.next_sweep = now + 60

    # All operations on the index, reservations and rename are serialized.
    # A slow upload or download never holds the store lock on the network.
    def current(self, name):
        old = self.rows.get(name)
        if old and old.until <= time.time():
            (self.root / name).unlink(missing_ok=True)
            self.used -= old.size
            del self.rows[name]
            return None
        return old

    def pressure(self):
        if len(self.rows) >= MAX_BOXES or self.used >= self.capacity:
            return "full"
        if (time.monotonic() < self.busy_until or len(self.rows) >= MAX_BOXES * .8
                or self.used >= self.capacity * .8):
            return "busy"
        return "ready"

    def limit(self, client, size=0):
        with self.lock:
            pair = self.clients.pop(client, None)
            if pair is None:
                pair = (Bucket(96, 3), Bucket(54 * MIB, 12 * 1024))
            self.clients[client] = pair
            if len(self.clients) > 1024:
                self.clients.popitem(last=False)
            buckets = (self.traffic, pair[1]) if size else (self.requests, pair[0])
            amount = size or 1
            wait = max(b.wait(amount) for b in buckets)
            if wait:
                self.busy_until = time.monotonic() + min(300, wait)
                raise Refused(429, wait)
            for bucket in buckets:
                bucket.credit -= amount

    def lookup(self, name, download):
        with self.lock:
            box = self.current(name)
            if not download or not box or not box.size:
                return box, None
            file = (self.root / name).open("rb")
            file.seek(HEADER.size)
            return box, file

    def check(self, name, expected, size):
        old = self.current(name)
        if expected != (old.tag if old else None):
            raise Refused(412)
        if not size and (not old or old.state != WAITING):
            raise Refused(412)
        if ((not old and len(self.rows) >= MAX_BOXES)
                or self.used - (old.size if old else 0) + size > self.capacity
                or shutil.disk_usage(self.root).free < self.reserve + size):
            self.busy_until = time.monotonic() + 300
            raise Refused(507, 300)
        return old

    def put(self, name, expected, size, source=None, receipt=None):
        with self.lock:
            old = self.check(name, expected, size)
        temp = tempfile.NamedTemporaryFile(dir=self.root, prefix="pending-", delete=False)
        try:
            with temp:
                temp.seek(HEADER.size)
                if size:
                    remaining = size
                    digest = hashlib.sha256()
                    until = time.monotonic() + 90
                    while remaining:
                        part = source.read(min(remaining, CHUNK))
                        if not part or time.monotonic() > until:
                            raise Refused(408)
                        digest.update(part)
                        temp.write(part)
                        remaining -= len(part)
                    box = Box(int(time.time()) + TTL, digest.digest(), WAITING, bytes(32), size)
                else:
                    state = SAVED if receipt else FULL_COPY
                    box = Box(int(time.time()) + TTL, old.digest, state, receipt or bytes(32), 0)
                temp.seek(0)
                temp.write(box.header())
                temp.flush()
                os.fsync(temp.fileno())
            with self.lock:
                old = self.check(name, expected, size)
                os.replace(temp.name, self.root / name)
                self.rows[name] = box
                self.used += size - (old.size if old else 0)
                directory = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY)
                try:
                    os.fsync(directory)
                finally:
                    os.close(directory)
            return box
        finally:
            Path(temp.name).unlink(missing_ok=True)


class Handler(http.server.BaseHTTPRequestHandler):
    timeout = 15

    def log_message(self, *args):
        pass  # No access log, addresses, capabilities, bodies or receipts.

    def respond(self, code, box=None, retry=0, payload=None):
        self.send_response_only(code)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Connection", "close")
        self.send_header("Vary", "Origin")
        self.send_header("X-Sync-Load", self.server.store.pressure())
        if self.headers.get_all("Origin") == [self.server.origin]:
            self.send_header("Access-Control-Allow-Origin", self.server.origin)
            self.send_header("Access-Control-Expose-Headers",
                             "ETag, X-Receipt, X-Sync-Load, Retry-After, X-Online")
            if self.command == "OPTIONS":
                self.send_header("Access-Control-Allow-Methods", "GET, HEAD, PUT, DELETE, OPTIONS")
                self.send_header("Access-Control-Allow-Headers",
                                 "Authorization, Content-Type, If-Match, If-None-Match, X-Receipt, X-Online")
                self.send_header("Access-Control-Max-Age", "600")
        if getattr(self, "online", None) and code in (200, 204):
            self.send_header("X-Online", self.online)
        if retry:
            self.send_header("Retry-After", str(retry))
        if box:
            self.send_header("ETag", box.tag)
            if box.state != WAITING:
                self.send_header("X-Receipt", encode(box.proof) if box.state == SAVED else "full")
        if payload is not None:
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
        elif code == 200 and box:
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(box.size))
        self.end_headers()
        if payload is not None and self.command != "HEAD":
            self.wfile.write(payload)

    def single(self, name):
        values = self.headers.get_all(name, [])
        if len(values) > 1:
            raise Refused(400)
        return values[0] if values else ""

    def route(self):
        store = self.server.store
        origin = self.single("Origin")
        # The loopback proxy replaces this field with the actual client IP.
        client = hashlib.sha256((self.single("X-Inbox-Client") or self.client_address[0]).encode()).digest()
        store.limit(client)
        if self.path == HEALTH and self.command in ("GET", "HEAD"):
            return self.respond(200, payload=json.dumps({"status":store.pressure()}).encode())
        if self.path != ROUTE:
            raise Refused(404)
        if origin != self.server.origin:
            raise Refused(403)
        if self.command == "OPTIONS":
            return self.respond(204)
        auth = self.single("Authorization")
        token = decode(auth[7:]) if auth.startswith("Bearer ") else None
        if not token:
            raise Refused(401)
        name = "box-" + hashlib.sha256(token).hexdigest()
        if self.command in ("GET", "HEAD"):
            if self.command == "GET":
                self.online = store.presence(token, self.single("X-Online"))
            box, file = store.lookup(name, self.command == "GET")
            if file is None:
                return self.respond(200 if box and box.size else 204, box)
            with file:
                store.limit(client, box.size)
                self.respond(200, box)
                shutil.copyfileobj(file, self.wfile, CHUNK)
            return
        expected = self.single("If-Match")
        absent = self.single("If-None-Match")
        if expected:
            if absent or not re.fullmatch(r'"[A-Za-z0-9_-]{43}"', expected):
                raise Refused(400)
        elif self.command == "PUT" and absent == "*":
            expected = None
        else:
            raise Refused(428)
        if self.command == "DELETE":
            value = self.single("X-Receipt")
            proof = decode(value)
            if not proof and value != "full":
                raise Refused(400)
            return self.respond(204, store.put(name, expected, 0, receipt=proof))
        if (self.single("Content-Type") != "application/octet-stream"
                or self.single("Transfer-Encoding") or self.single("Content-Encoding")):
            raise Refused(415)
        length = self.single("Content-Length")
        if not re.fullmatch(r"[0-9]{1,9}", length):
            raise Refused(411)
        size = int(length)
        if not 228 < size <= MAX_BODY:
            raise Refused(413)
        store.limit(client, size)
        return self.respond(204, store.put(name, expected, size, self.rfile))

    def handle_route(self):
        try:
            self.route()
        except Refused as error:
            self.respond(error.status, retry=error.retry)
        except (ConnectionError, TimeoutError):
            pass
        except OSError:
            self.respond(503, retry=60)

    do_GET = do_HEAD = do_PUT = do_DELETE = do_OPTIONS = handle_route


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    request_queue_size = 12

    def __init__(self, port, store, origin):
        self.store, self.origin = store, origin
        self.slots = threading.BoundedSemaphore(4)
        super().__init__(("127.0.0.1", port), Handler)

    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.slots.release()

    def service_actions(self):
        self.store.sweep()

    def handle_error(self, request, address):
        # Don't let the default handler print addresses on disconnect.
        self.store.busy_until = time.monotonic() + 60


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, required=True)
    parser.add_argument("--port", type=int, default=18730)
    parser.add_argument("--origin", default="https://302.social")
    args = parser.parse_args()
    os.umask(0o077)
    with Server(args.port, Store(args.directory), args.origin) as server:
        print(f"Device sync listening on loopback port {server.server_port}", flush=True)
        server.serve_forever(poll_interval=5)


if __name__ == "__main__":
    main()
