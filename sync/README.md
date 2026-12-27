# Device and message inboxes

This optional Python 3.10+ service lets an unlocked phone leave an encrypted update for a laptop that opens later. The static site works without it. A separate [conversation inbox](../docs/protocol/protocol.md#asynchronous-conversation-delivery) uses the same endpoint for encrypted messages between different people. The host stores opaque packets and pickup markers. It has no sign-in keys. A shared LLAP relay and the connection service have separate jobs. The wire format is [LLAP asynchronous device inboxes](../docs/protocol/protocol.md#asynchronous-device-inboxes).

## Local test

Run `python3 -B -m unittest discover -s sync -v` at the site root. To run the service, use `python3 -IB sync/inbox.py --directory data/inbox --origin http://127.0.0.1:3020`. It listens on 127.0.0.1 only. Set the site’s [inbox address](../docs/app/inbox-service.js) to the absolute endpoint URL for that origin. Use HTTPS outside loopback. The site origin must match exactly and should host only code you trust.

## Hosting

1. Pick an existing HTTPS host. Copy `inbox.py` to `/usr/local/lib/302-inbox/inbox.py` and `302-inbox.service` to `/etc/systemd/system/`, both owned by root. The unit allows requests from `https://302.social`. For another site, append `--origin https://your.site` to ExecStart. Run `systemctl daemon-reload` and `systemctl enable --now 302-inbox`.
2. Check `curl -f http://127.0.0.1:18730/302-sync/health`. Keep this port private. The unit provides a dedicated, private state directory. One service process must have exclusive use of the directory. Do not back it up or serve its files.
3. Inside the matching HTTPS site block, import the absolute path to `inbox.caddy` before your fallback. Preserve the existing routes. Leave request logging off, including header and body capture. The proxy must **replace** any client-supplied X-Inbox-Client with the remote address. Check the result with `caddy validate --config /etc/caddy/Caddyfile` before a graceful reload. Plan around [existing WebSocket connections](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#streaming), which a proxy reload can interrupt.
4. Verify `https://your.host/302-sync/health`. Configure your own site build to use `https://your.host/302-sync/v1/box`. Changes of address create separate inboxes. Update all devices together and get fresh permission on each. Keep the manual update option available.
5. To stop hosting, remove the import, validate and reload the proxy, then disable the unit. Give users time to collect outstanding changes first. A stopped service no longer expires its files.

## Transport

Use a fixed URL, no cookies, no redirects and no credentials in the URL. Preserve `Cache-Control: no-store` on every response, including empty ones. Never put a caching proxy in front of inboxes. Browsers can reuse [CORS permission](https://developer.mozilla.org/en-US/docs/Glossary/Preflight_request) for 10 minutes without storing the updates. Send the directional capability as Authorization Bearer over HTTPS. The service hashes it for a filename and never interprets the binary payload. Browser access is limited to the configured origin. Origin alone does not authenticate a client. Bearer access allows reading, replacing or dropping that box. Endpoints must check every packet independently.

* GET returns the current bytes with a quoted base64url SHA-256 ETag or 204 for no queued bytes. HEAD returns the same headers without a body.
* PUT application/octet-stream replaces a box only with If-Match set to its current ETag, or If-None-Match set to * for an absent box. It returns 204 with the new ETag after saving. A stale writer gets 412 and should recheck. The largest body is 26,214,628 bytes.
* DELETE with If-Match and X-Receipt replaces only that exact waiting upload with its receipt. Send the encrypted packet's random receipt **after** a durable merge. If a verified packet needs a missing base, send the literal `full` instead. GET and HEAD return 204 with the prior ETag and X-Receipt for this state. Never treat a missing box, an unmatched receipt or a successful upload as proof of delivery.
* Pending packets and receipt markers expire after seven days. Reads enforce expiry even between sweeps. Replacing a file is atomic. Expiry and deletion do not guarantee physical erasure. The carrier can observe network addresses, capabilities, sizes and timing. It can delay, replay or discard data. There is no backup or guaranteed delivery.

## Optional online indicator

GET can carry `X-Online: destination.milliseconds.signature`. Destination is the unpadded base64url SHA-256 digest of the reverse directional capability bytes. The other fields are the device clock (13 decimal digits) and base64url signature of an LLAP statement named `presence` with `{from, to, at}` (sending slot, receiving slot, numeric milliseconds). The service returns `X-Online: v1` or the latest `milliseconds.signature` addressed to the hash of the GET capability. Receiving does not require sharing. HEAD excludes the hint.

Only devices verify signatures, recipient, current routes and freshness. The host can associate both directions, see times and potentially identify known key pairs. The reference service keeps at most 4,096 hints in RAM for 35 seconds, separate from files, receipts and capacity accounting. Don’t log these headers. A modified service or recipient could keep a record. A missing hint says nothing about availability.

## Capacity

Use the aggregate health URL and the X-Sync-Load header. `busy` means near capacity (80%), recent throttling or a storage problem. `full` means no more slots or bytes. Repeated 429 or 507 responses warrant checking storage, traffic and the unit’s resource use. Let existing deliveries drain before inviting more people. The client retries and keeps the original copy. The service never evicts a different unexpired update to fit a new one.

Defaults are four simultaneous handlers, 1,024 slots, 192 MiB of waiting bodies, a 1 GiB disk reserve and a seven-day lifetime. Allow extra disk space for temporary replacements and open downloads. Request and byte budgets have separate global and per-address bursts. The byte budget counts payloads admitted by the service in both directions. It does not cap provider billing, HTTP overhead or traffic arriving at the reverse proxy. Counters live in memory and reset on restart. A third party can allocate new boxes up to these limits. This small pilot is unsuitable for unrestricted high-volume hosting.
