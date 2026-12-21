# 302.social

**HTTP 302 Found. Redirecting the internet back to people.**

302.social is an installable social app built on [🖖 LLAP](https://github.com/david-andrew/llap). You start with yourself. When you and a friend confirm each other in person, both your networks gain a route to each other. Direct links, indirect paths and reports are shown from your own starting point.

**Local pilot.** Use disposable profiles and nonsensitive data. The public relay retains profiles, links, posts, replies, votes, reports, blocks, message addresses and history. Anyone can download that log, including records outside their own network. Direct-message text is encrypted. A link is a human assertion. It cannot guarantee a unique, honest or human account.

## Run

Use Node 24.12 or newer and a modern browser with Web Crypto support for Ed25519 and X25519. Put the two repositories side by side as `llap` and `302.social`. The app depends on the local build of LLAP. From this directory run the following.

```sh
(cd ../llap && npm ci && npm run build && npm test)
npm ci
npm run build
npm test
npm start
```

Open http://127.0.0.1:3020. The app includes a relay. You do not need to start another one. Use `npm run dev` for the development server on the same port. Rebuild LLAP after editing it. The production build adds a service worker that caches the interface and sample assets. Signing in, synchronizing and confirming real links require a connection.

By default only this machine can connect. For separate phones use a trusted HTTPS origin with camera access. An ordinary LAN HTTP address lacks the secure browser context required for keys and camera access. Keep the server on loopback behind a reverse proxy, forward /v1/updates without buffering, and use the same origin for the app and API. `PORT`, `HOST`, `DB` and `PEERS` configure the bundled relay. Default storage is `data/relay.sqlite`. Do not put this prototype directly on the public internet.

## Try it

1. A fresh browser opens a fictional sample. Choose **Link up → Try a sample link** to rehearse both confirmations. Try following someone, searching by place, voting on replies or exploring My network. Reloading resets sample data. It never goes to the relay.
2. Choose **Start my network**. Pick a passphrase and download the encrypted backup. Use a second browser profile or a private window to create a second identity. Separate tabs normally share one profile.
3. Open **Link up** on both devices. Compare the codes on the two screens. Either side can scan first or type the code. Confirm only if you are together. Both confirmations must arrive within ten minutes. A friend can also review an incoming confirmation on the Link up screen.
4. Post a note, exchange messages, or open **My network → Network polls**. A third profile linked only through the second one demonstrates indirect access. Remove that bridge and check the message thread again.
5. Check a profile for the path, follow controls, an in-person recheck, reporting, unlinking and blocking. An unlink can leave another path. A block stops messages in both directions. Reports are public and can be withdrawn. Their original records persist.
6. For a different service, **Settings → Verify for another app** signs a short-lived request. Use [the example client](https://github.com/david-andrew/llap/blob/main/examples/check.ts) and only respond to requests you started. Never give another app a backup or passphrase.

## Device loss

The browser stores encrypted keys in IndexedDB. Passphrases derive a key with PBKDF2-HMAC-SHA-256 (600,000 iterations and 16 random salt bytes). AES-256-GCM protects the key file. Optional WebAuthn PRF support lets a passkey unlock a second local copy. The browser or authenticator decides whether to ask for a face, fingerprint or PIN. Reload or choose **Settings → Lock this device** to lock this tab. Close all other open tabs on shared devices.

To move devices, install or open the same site and choose **Start my network → Restore from a backup**. Supply the file and passphrase. Following and bookmarks are local to that browser. A synced passkey alone cannot restore the file. If you cannot recover both parts, create a new profile. If the old device or keys may be compromised, have contacts unlink the old profile and confirm your new one in person. Restoring the same keys cannot disable a stolen copy.

## Checks and design

`npm run test:e2e` runs the production build in headless Chromium with isolated browser contexts and an in-memory relay. Build first. Set `CHROMIUM_PATH` to a compatible Chromium binary or install the matching Playwright Chromium locally. Optional `SNAPS` selects an existing directory for screenshots. The camera test supplies a video stream made from the second browser's QR. Physical camera focus, passkey support and mobile installation need device testing.

Read the [design notes](docs/design.md), the [LLAP specification](https://github.com/david-andrew/llap/blob/main/docs/protocol.md) and the [sample photo inventory](public/art/sources.txt). Each inventory row lists the image ID under https://images.unsplash.com/photo-, the local basename and the requested width. Sample profiles and conversations are fictional. Photos are illustrative and imply no affiliation or endorsement. See the [Unsplash license](https://unsplash.com/license).
