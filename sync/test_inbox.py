# SPDX-License-Identifier: AGPL-3.0-only
import hashlib
import http.client
import io
import os
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

import inbox

ORIGIN = "https://app.example"


class InboxTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.store = inbox.Store(self.root, capacity=4096, reserve=0)
        self.server = inbox.Server(0, self.store, ORIGIN)
        runner = threading.Thread(target=self.server.serve_forever, args=(.02,))
        runner.start()
        self.addCleanup(runner.join)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.key = inbox.encode(os.urandom(32))
        self.proof = inbox.encode(os.urandom(32))
        self.update = os.urandom(1200)

    def request(self, method, status, body=None, route=inbox.ROUTE, **headers):
        client = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=2)
        try:
            client.request(method, route, body=body, headers={
                "Origin": ORIGIN, "Authorization": "Bearer " + self.key,
                "Content-Type": "application/octet-stream", **headers})
            response = client.getresponse()
            self.assertEqual(response.status, status)
            self.assertEqual(response.headers["Cache-Control"], "no-store")
            return response.headers, response.read()
        finally:
            client.close()

    def send(self, data, tag=None, status=204):
        headers = {"If-Match": tag} if tag else {"If-None-Match": "*"}
        fields, _ = self.request("PUT", status, data, **headers)
        if status == 204:
            self.assertEqual(fields["ETag"], '"' + inbox.encode(hashlib.sha256(data).digest()) + '"')
        return fields["ETag"]

    def accept(self, tag, status, receipt=None):
        return self.request("DELETE", status, **{"If-Match": tag, "X-Receipt": receipt or self.proof})

    def test_presence_is_optional_bounded_and_separate_from_delivery(self):
        def target(key):
            return inbox.encode(hashlib.sha256(inbox.decode(key)).digest())
        other = inbox.encode(os.urandom(32))
        proof = "1730000000000." + inbox.encode(os.urandom(64))
        def poll(key, peer):
            return self.request("GET", 204, Authorization="Bearer " + key,
                                **{"X-Online":target(peer) + "." + proof})[0]["X-Online"]
        self.assertEqual(poll(self.key, other), "v1")
        self.assertEqual(self.request("GET", 204, Authorization="Bearer " + other)[0]["X-Online"], proof)
        self.assertEqual(self.request("GET", 204)[0]["X-Online"], "v1")
        self.assertEqual(poll(other, self.key), proof)
        self.assertEqual(poll(self.key, other), proof)
        self.assertFalse(list(self.root.iterdir()))
        with patch.object(inbox, "MAX_ONLINE", 2):
            poll(self.key, self.proof)
            self.assertEqual(len(self.store.online), 2)
        self.assertIsNone(self.request("HEAD", 204)[0]["X-Online"])
        tag = self.send(self.update)
        self.accept(tag, 204)
        with patch.object(inbox.time, "monotonic", return_value=time.monotonic()+40):
            self.store.sweep()
        self.assertFalse(self.store.online)
        headers = self.request("GET", 204, **{"X-Online":"bad"})[0]
        self.assertEqual(headers["ETag"],tag)
        self.assertEqual(headers["X-Receipt"],self.proof)
        self.assertEqual(headers["X-Online"], "v1")

    def test_cors_and_capacity(self):
        headers, _ = self.request("OPTIONS", 204, Authorization="")
        self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN)
        self.assertIn("X-Receipt", headers["Access-Control-Allow-Headers"])
        self.assertIn("X-Online", headers["Access-Control-Allow-Headers"])
        self.assertIn("X-Online", headers["Access-Control-Expose-Headers"])
        self.assertIn("ETag", headers["Access-Control-Expose-Headers"])
        self.assertIsNone(headers["Access-Control-Allow-Credentials"])
        headers, _ = self.request("GET", 403, Origin="https://another.example")
        self.assertIsNone(headers["Access-Control-Allow-Origin"])
        self.request("GET", 401, Authorization="")
        self.request("GET", 404, route=inbox.ROUTE + "/other")
        self.request("PUT", 428, self.update)
        self.send(b"x" * 64, status=413)
        self.send(b"x" * 5000, status=507)
        self.assertEqual(self.store.used, 0)
        self.assertIn(b"busy", self.request("GET", 200, route=inbox.HEALTH)[1])
        self.store.requests.credit = 0
        self.store.requests.last = time.monotonic()
        self.assertGreaterEqual(int(self.request("GET", 429)[0]["Retry-After"]), 1)

    def test_replacement_survives_restart_then_receipt_replaces_bytes(self):
        self.request("GET", 204)
        tag = self.send(self.update)
        self.send(self.update, status=412)
        self.request("GET", 204, Authorization="Bearer " + inbox.encode(os.urandom(32)))
        self.assertEqual(self.request("HEAD", 200)[0]["ETag"], tag)
        other = os.urandom(2400)
        latest = self.send(other, tag)
        self.assertNotEqual(tag, latest)
        self.assertEqual(self.store.used, len(other))
        self.accept(tag, 412)
        self.send(self.update, tag, 412)
        self.server.store = inbox.Store(self.root)
        self.assertEqual(self.request("GET", 200)[1], other)
        self.accept(latest, 204)
        self.accept(latest, 412)
        file, = self.root.iterdir()
        self.assertEqual(file.stat().st_size, inbox.HEADER.size)
        self.assertNotIn(self.key, file.name)
        self.assertNotIn(self.key.encode(), file.read_bytes())
        self.server.store = inbox.Store(self.root)
        headers, _ = self.request("GET", 204)
        self.assertEqual(headers["ETag"], latest)
        self.assertEqual(headers["X-Receipt"], self.proof)
        self.assertEqual(self.server.store.used, 0)

    def test_base_reset_expiry_and_busy_storage_preserve_the_previous_copy(self):
        tag = self.send(self.update)
        self.store.reserve = 1 << 60
        self.send(b"y" * 1300, tag, 507)
        self.store.reserve = 0
        self.assertEqual(self.request("GET", 200)[1], self.update)
        self.accept(tag, 204, "full")
        self.assertEqual(self.request("HEAD", 204)[0]["X-Receipt"], "full")
        self.send(self.update, tag)
        with patch.object(inbox.time, "time", return_value=time.time() + inbox.TTL + 1):
            self.store.sweep()
            self.request("GET", 204)
        self.assertEqual(self.store.used, 0)
        self.assertFalse(list(self.root.iterdir()))

    def test_interrupted_replacement_and_competing_writers(self):
        tag = self.send(self.update)
        name, = self.store.rows
        with self.assertRaises(inbox.Refused):
            self.store.put(name, tag, 1200, io.BytesIO(b"partial"))
        self.assertEqual(self.request("GET", 200)[1], self.update)
        final = os.urandom(960)
        test = self

        class Slow:
            def read(self, length):
                test.send(final, tag)
                return bytes(length)
        with self.assertRaises(inbox.Refused) as error:
            self.store.put(name, tag, 400, Slow())
        self.assertEqual(error.exception.status, 412)
        self.assertEqual(self.request("GET", 200)[1], final)
        self.assertEqual(len(list(self.root.iterdir())), 1)
