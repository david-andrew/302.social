# 302.social

**Everyone here is real.** Like the internet used to be: no bots, no ads, no algorithm.

Inspired by [Internet Friends, xkcd #3338](https://xkcd.com/3338/).

[Open 302.social](https://302.social/) · [Try the demo](https://mock.302.social/) · [Read without scripts](https://mock.302.social/#read) · [How links work](https://302.social/guide.html) · [🖖 LLAP](https://github.com/david-andrew/llap)

Two people meet, compare eight words and confirm a link. People connected through those links can message one another, start group chats, make calls and discuss posts in threads. There are no ads or infinite scroll. You can follow a writer outside your network to read their posts. Only that person gets added to Following. A follow never grants messaging, replying or rating access.

**Early experiment.** Try a disposable profile. A link is a personal assertion. It can’t guarantee a human, unique identity or honest behavior. Anyone who receives a network update can copy public profiles, links, public posts, votes, reports and blocks. The contents of messages and restricted items are encrypted. The sender, receiving devices, timing and approximate size remain visible. Keep sensitive information out of this pilot.

## Serve the site

Publish the files in [docs](docs/) directly over HTTPS. They are the deployed website. GitHub Pages publishes that directory on the main branch with Jekyll disabled. There is no package install, build step, framework, analytics or runtime CDN. For another host, omit `CNAME` or change it to your own domain.

Any static web server will do. For example, with Python 3 from this directory run the following and open http://127.0.0.1:3020.

```sh
python3 -m http.server 3020 --directory docs --bind 127.0.0.1
```

Alternatively run `node server.mjs` using Node 24.12 or later. Use HTTPS for other devices. Opening a file directly or using plain HTTP on your LAN won’t provide the secure context needed for camera access, keys and offline installation.

## Try it

See [what people come here to do](STORIES.md) and the [real-device testing checklist](HARDWARE.md). Add hardware results as you get them.

1. A first visit offers setup. Returning users unlock their own profile. To practice, open [the demo](https://mock.302.social/). Try **Link up → Try a sample link**, a threaded reply, search by topic or place and **My network → Discover**. The people and conversations are fictional. Changes disappear on reload. The [demo site](https://github.com/david-andrew/mock.302.social) runs on its own origin. The [bundled copy](https://302.social/mock/) also works offline once cached.
2. If you have a group invitation, use it before linking with anyone. Otherwise select **Create a profile**. Use a unique passphrase of at least 16 characters and keep the encrypted backup somewhere safe. Use a second device or a separate browser profile for the other person. Two tabs normally share one identity.
3. Open **Link up** together. Scan each other’s codes in either order. The words appear on a separate screen. Choose the same language, read all eight in order and stop if anything differs. Both people must explicitly agree before their public histories are exchanged. Wait for **You’re linked!** on both screens. [Without internet](docs/guide.html#codes), try the same Wi-Fi or one phone’s hotspot. If the screens can’t connect, use the file option and send the last update back if asked. Never send a backup.
4. Try a post, a message, a public poll and a report. Message delivery is automatic on 302.social. Wait for **Ready for pickup** or **Delivered** before closing the sending browser. A private message requires an unbroken path in each direction. Unlinking removes one connection. Another route may remain. A block stops both directions in clients that have received it.
5. For a [group service that requires an invitation](docs/guide.html#group), use its invitation. **Advanced setup** is for a public relay. This posts the whole public record to a server you choose. Use a trusted HTTPS LLAP origin. With the two repositories side by side, `node server.mjs --relay` can host a local development relay on the same origin. Enter its loopback URL explicitly. The optional server uses SQLite in `data/relay.sqlite` or `DB`. It’s for local tests.
6. To try another app, use **Settings → Tools and other apps → Verify for another app** with the [one-time verification example](https://github.com/david-andrew/llap/blob/main/examples/check.js). Only answer requests you started on the original site.

## Keep in touch on different schedules

For a [first trial with two friends](docs/guide.html#group), [ask a volunteer](docs/host.html#volunteer) or [host a new group](docs/host.html) on one Linux computer. Friends need a browser and an invitation. The organizer opens the host invitation in a regular browser, creates a profile, confirms the service and saves a backup. Use **Invite a friend** on the original device for each new person. A link or QR is good for one admission within 24 hours. Anyone with a copy can claim it first. Use a private channel. Joining authorizes the service to store the profile, any earlier entries you approved and future public changes. Participants still link in person, then choose **Messages → New group**. Try closing the site before another person replies and returning the next day. Keep an existing way to reach each other while testing.

Use the invitation before linking or exchanging updates. A browser-only profile on its original device can bring its own profile versions and posts. [Review the earlier entries](docs/guide.html#join) before sharing them. Use the invitation before creating restricted items, pets or additional profile fields. An invitation cannot move those records, other people’s records, linked devices, replies or hidden posts. Signed history is a chain, so you cannot omit a version of your profile or select a subset of posts. Private drafts stay out of this transfer.

The browser saves the profile before contacting the service. A review covers one address and the exact signed history on screen. An edit in another tab invalidates that review. Joining can be interrupted after the service receives some entries. Use **Review signup** on the same device. For a multi-entry transfer the app checks the service’s signed history and sends only missing entries after fresh approval. [Invitation tests](tests/first-posts.test.mjs) cover cancellation, partial delivery, stale approvals and histories that must stay local.

A new paired device or a restored profile uses the address and **invitation-only** option with its own proof of access. Neither a one-use invitation nor the temporary session credential is put in a backup. Removing access at the service can’t recall existing copies.

On 302.social, [message delivery](docs/guide.html#messages) lets browser profiles write at different times. Automatic includes encrypted pickup for existing and new browser profiles. Private turns it off. Use Settings → Chats and sharing to change it independently. The beta repairs missing delivery queues for active signed chats from the last seven days on the original sending device. It skips drafts, explicit opt-outs, inactive recipients and messages from other devices. A retry carries the earlier signed history through that message. A self-hosted site needs an [inbox endpoint](sync/README.md) for this option. Direct connections and file exchange still work without one. A dedicated LLAP relay can provide longer retention and optional alerts.

An existing browser profile can [switch to a relay](docs/guide.html#relays) under **Settings → Sync and servers → Shared relay**. For a new service, exchange the latest updates, pause writing, choose **Prepare a new relay** on one device and follow the [LLAP setup instructions](https://github.com/david-andrew/llap#start-a-new-relay-from-a-browser-network). Keep the signed file and database outside the public site. The initializer runs locally. It does not deploy a service.

**Check relay** downloads the history without uploading local records. A switch requires every locally known signed record, including records from other people. The app checks again before saving and tracks the relay’s order separately if people received changes in a different order. **Switch to browser only** leaves old copies on the server. Review the last signed change before resuming. Switching ends live sessions and applies only to this device.

## Verify a profile from another site

Open the [standalone LLAP example](https://github.com/david-andrew/llap/blob/main/examples/browser.html) on your own HTTPS origin or use [the small browser helper](https://github.com/david-andrew/llap#ask-from-a-browser). The app opens a dedicated approval window on 302.social. Both sides check the browser’s origin and window reference. The user unlocks the original device and approves a single request. The response contains a stable public ID, the request and a signature. A stable ID is linkable across sites. A verifier checks the original challenge once and chooses its own graph and root. Developers can implement the [same flow](docs/protocol/protocol.md#browser-approval) on their own profile provider.

Only approve a request you initiated at an address you recognize. The approval window never contacts a relay. Its local device state may be stale. If you use a relay, the window requires your passphrase because it cannot check for pending device locks. Copied requests can claim arbitrary origins. Read the [guide to verification](docs/guide.html#verification) before using the manual fallback.

The [independent community garden example](https://github.com/david-andrew/llap/tree/main/examples/club) checks a one-time request against the garden’s current network before returning a sample schedule. A community can choose the root profile, number of separate paths and how recent each link must be. Try the same [local calculation](docs/protocol/protocol.md#local-connection-policy) from a connected profile under **Check our paths**. Older links remain active and the preview changes no permissions.

For a short event with a stable group, choose [Use in an app I run](docs/guide.html#my-app) in **Settings → Sync and servers → Exchange updates** on a browser-only profile. Get a signed network file and matching settings for the [file-based example](https://github.com/david-andrew/llap#run-the-check-without-a-relay). The service operator chooses these independently of the visitor. The example checks the exact checkpoint and stops at the chosen deadline. That deadline cannot recall a copy. Changes after export, including blocks and revocations, can be missing.

## Meeting in person

Start on any active device, including a linked phone. **Link up** shows your code and opens the camera. Keep the code on screen while your friend scans it. The checks show who has whose code. With one camera, use **Continue with one code** after the first scan. **Can’t scan?** has text and files. **More options** has connection settings.

The app uses its usual room service when available. When offline or unable to open a room it tries a [nearby introduction](docs/protocol/protocol.md#nearby-introduction-without-a-room-service) through the in-app camera. Both devices need the site already loaded and a network that allows them to reach each other. Try shared Wi-Fi or join one phone’s hotspot. Some browsers hide local addresses and some networks isolate clients. Keep both cameras facing the codes as they update. Only signed setup details travel in these codes. Neither a successful connection nor a scan proves physical proximity.

If no direct connection works, compare the [shared words](docs/protocol/protocol.md#human-readable-comparison) for the two profiles and approve on both devices. Exchange updates using an available system share target or save and open files. Anyone with a file can keep the public history. Each device signs the link once it has the other profile. An earlier removal or lapsed confirmation changes those words, so the two compare once more after their histories meet. An approval lasts ten minutes.

If you scan with a separate camera app, check the website address, start or unlock a profile, and choose **Connect screens**. Show your return code to your friend. Opening the [URL fragment](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment) alone never joins a room. The browser app clears the fragment and keeps the invitation in memory while you set up. Scanners and browsers can retain copies. In-app scanning parses the ticket without visiting the supplied website. **Can’t scan?** accepts plain LLAP text, browser links and files.

The five-minute QR contains a signed introduction, independent of your history size. Before the comparison, the other person can learn your name, public keys and network address. The meeting service sees your IP address, reusable room identifier and connection timing. The optional Google STUN service sees your IP address. Direct connections can fail on restrictive networks. The meeting channel has no audio or video transceivers and closes when you leave. It doesn’t enable ongoing direct connections.

Each person checks the same eight words and confirms in person. The app then exchanges the entire public record, including links, posts, reports, blocks and encrypted message metadata. When both screens support it, they first compare lists of signed record IDs and send only the records the other screen needs. Both still verify the complete history. First meetings with no shared records still transfer every inline photo. The pilot still has a 24 MiB local limit. An interruption after signing can leave one side waiting. Exchange normal updates if the two screens disagree. The [meeting protocol](docs/protocol/protocol.md#in-person-meetings) uses ordinary LLAP link events. A linked device shows a compact v2 code containing its signed grant, including its time and previous event ID. The owner key remains on the original device. A peer checks for any known removal before accepting a comparison and verifies the full history before saving a link. A removal may still be in transit. Sync after meeting to bring the new link to your other devices. If either screen runs older software, update it.

Two profiles using the same invitation-only service can exchange [temporary scan checks](docs/protocol/protocol.md#optional-group-scan-checks) through their existing update streams. The service sees the pair and timing. No scan is added to shared history. Profiles on a service without this extension can advance to the comparison by hand after scanning. All group members can use **Find each other by words** instead.

If you have no way to send a file, an optional fallback is a [series of smaller QR codes](docs/guide.html#codes). This works without a connection for signed updates, encrypted messages, device approvals and private sync. Show the sender’s screen to the in-app scanner. Pause or step through missed codes by hand. A series can hold up to 42 KiB of update text. The receiver accepts codes in any order, discards partial sets after five minutes and still checks the complete update. Use a file for larger histories or older clients.

For interrupted links, open **My network → Unfinished meetings** while you’re together. Review shows who signed and when the ten minutes run out. A first confirmation adds no access. A check-in keeps an existing link. Only the original device can withdraw an outstanding first confirmation. A first confirmation left unanswered for ten minutes expires: the original device signs the same reset on its own and shows a notice, and an answer that arrives later no longer completes the link. Pass on the signed reset to stop an earlier comparison completing on other copies.

## People I know

Open a profile in your network and choose **We know each other → Send request**. The other person can confirm or decline. **People I know** includes in-person links and people who have confirmed with you that you know each other. You can choose this audience for posts and profile items, online status and calls. **In-person links only** keeps its original narrower meaning. Following a writer never changes either audience. See [how to confirm](docs/guide.html#friends).

[LLAP requests](docs/protocol/protocol.md#optional-friend-requests) use two-person encrypted mail. Participants and timing remain visible. They do not produce conversation bubbles or unread counts. The personal audience is resolved to an exact list before encryption, checked again at publication and never used to create a path, weight a report or delegate recovery. Updates propagate through existing channels. A temporary loss of reach suspends the confirmation. Blocking invalidates it even after unblocking.

## Choose an audience

Use **Who can see this?** when writing a post or adding a profile detail, bio, pet, community or photo. **Public** preserves the initial behavior. The other choices encrypt for your own devices, specific people or people within one, two, three or any number of links. Selecting a distance includes nearer people. The [reader list](docs/guide.html#privacy) is a snapshot of mutual reachability and active devices. Joining later never grants access. A private sync can bring earlier keys to a new device of an existing reader.

**Profile → Privacy** and **Settings → Privacy** lead to the same controls. Set a default indefinitely or for an hour, day or week. Filter by type or reader and select existing items to replace their audiences together or temporarily limit display. Each participant can independently limit a shared role. Neither can cancel the other person’s limit. Temporary limits are public requests to cooperating clients, including the exceptions. They only narrow visibility and expire on the reader’s clock. They cannot revoke keys. Replacing a previously public item leaves the original in signed history. A new post starts a new discussion. Earlier replies, votes and bookmarks stay with the previous version.

A profile photo is a 302.social extension, `social.302.portrait.v1`, that any of a person’s devices can sign. The browser crops it to a square of up to 256 pixels and about 9 KB, which takes three records. The latest revision wins, a removal wins a tie and the record ID settles the rest, so every copy agrees in any order. A restricted photo is an encrypted item named by that public record. See [portraits.js](docs/app/portraits.js).

Restricted [LLAP items](docs/protocol/protocol.md#restricted-items) use the `social.302.content.v1` application. A local view projects decrypted posts, replies, bios, details, profile cards and photo associations while unlocked. The public event log holds ciphertext. The app omits restricted content from writer pages and reading copies. Restricted replies use the same people as the original post. Public votes, claims and translation requests are unavailable there. The display name, profile ID, graph and public moderation activity remain public.

A protected item can reach up to 72 devices including the author's. Large items and changes that span multiple records require a host advertising [atomic series](docs/protocol/protocol.md#transport) with `LLAP-Series: 1`. Update the LLAP relay before trying those operations. The app refuses an unsupported batch without sending any part of it. Browser-only profiles can save locally and exchange ordinary signed updates. See the [projection tests](tests/visibility.test.js) and [browser tests](tests/visibility.test.mjs).

### Large public photos

On a browser-only profile, a new public post with a large JPEG can carry a small preview. The immediately preceding signed record identifies the re-encoded larger picture by length and digest. Both records are saved together with the encrypted file. Profile pictures, hosted posts, restricted items and older inline photos keep their original formats. A saved writer page, a manual network update or an invitation that imports a post carries the preview. The full file is public and readers can keep copies.

After both people confirm the link, compatible devices can request recent pictures from the author through an [optional LLAP data channel](https://github.com/david-andrew/llap/blob/main/docs/content.md). Closing it does not undo the link. Direct connections can pick up photos later. Up to four recent posts per author are checked automatically, with up to eight individual requests per connection including manual requests. Other people's larger files share a 2 MiB cache. Downloads pause when the browser nears the pilot storage limit. Previews stay in signed history.

This device stores each larger file in its own encrypted page. Bookmarks and drafts can change without rewriting the photo. A backup remains self-contained. The 24 MiB pilot limit includes the files. Automatic sync tracks which of your own photos each device has acknowledged separately from its record receipts. **Update all your devices** before trying this. Older readers can show previews, but an earlier app cannot open the new paged local store or import a private sync packet containing these files.

## Find a conversation

**Home → Catch up** gathers current replies to you, discussions you explicitly follow, claims and translation updates. Mark just the visible page as seen. The choice and discussion follows sync privately. Each feed page holds its place as new posts arrive. You can show the waiting posts, return to Home for a fresh view or stop at the end. Removed, blocked and muted content still drops out when the change reaches you.

Open **Explore** to browse topics and places. Search text, reply authors, topics and places locally. Try “picnic area” in the sample network. **Show matching reply** opens the answer with its parent even when it’s deep in a conversation. **Show matching translation** opens the exact version with attribution, the original and a way back to the full discussion. Try “al río” to compare two versions. An outside follow lets you search only that writer’s own posts. [Topics and places](docs/guide.html#places) groups network posts by name and keeps saved shortcuts private across paired devices. The app neither requests your location nor looks up addresses.

Unfinished posts and replies [save automatically](docs/guide.html#writing) in the encrypted profile. **Draft options** lets you save or discard them yourself. Look under **Home → Drafts** or **Saved → Drafts**. A reply stays attached to its exact parent, and your words are still available to copy if the parent disappears. Post drafts include the topic, place and image description. Reattach the photo before posting. Public exchange leaves these drafts out.

## Follow an outside writer

**Profile → Share my posts** signs a separate [writer page](docs/protocol/protocol.md#writer-pages) on the original device. Select up to 20 current public posts within 2 MiB. A page includes the writer’s key, name, optional public bio and selected posts. It excludes replies, network history and contacts. Check each selection for identifying details. A compact link stores the page in its fragment and works before login. Larger selections use a file. Neither option uploads posts automatically.

**Save reading copy** produces a standalone `writer.html` for reading and printing, even with scripts and networking disabled. It embeds the signed edition and the selected photos. To verify a file without signing in, use [Read a writer page](https://302.social/#read-writer). Import files from others there before opening them directly. The [reader](docs/app/edition.js) limits HTML to 6 MiB, checks the embedded LLAP edition and regenerates the original HTML byte for byte. It never runs the incoming document. Keep the original download. A host or editor that changes the file, even its spacing, breaks the comparison.

For a changing feed, serve the downloaded `writer.html` or `writer.json` over HTTPS at a stable address with CORS enabled for readers. Use **Following → Open a writer page** to approve that host, then **Check for updates** to request fresh editions. The client omits credentials and referrers, refuses redirects and rejects key changes or rollbacks. The server still sees a request from the device and may withhold a newer edition. A first-time reader needs a trusted source for the public key. Signed copies can sync privately between paired devices. External addresses remain local.

## Relationships, pets and communities

Open **Profile → Relationships, pets & communities**. [Try the demo](https://mock.302.social/) to see how Alex and Maya list the same two cats. Open **Sunday photo walk → Message members** to review the recipients and return to their existing chat. The demo uses disposable keys and goes through the same publication and acceptance steps as other profiles.

The [optional LLAP extension](docs/protocol/protocol.md#relationships-and-shared-cards) records an agreement between two people or a shared card with a stable ID. Personal roles can differ in each direction. The invitation’s participants and device references are public. Proposed wording and the card reference are encrypted for the two people’s current devices. A public acceptance publishes the agreed details. A [restricted agreement](docs/protocol/protocol.md#restricted-agreements) needs both people to approve the same labels and readers. A decline leaves the terms encrypted. Either person can withdraw. A card’s creator can retire it. Old copies can remain.

[Profile views](docs/app/profile-items.js) show associations in the current network. Outside the network, a profile opened from signed history shows only the author’s own public fields and card descriptions. It omits the other people. Portable writer pages omit all cards. A group or pet never gets a key, a vote or a route to another person. For private groups, start an ordinary conversation instead of publishing a community. Opening a card’s chat reviews the exact recipients, checks current paths and reuses a conversation only for the same people. Changes to a community never change the participants of an earlier chat.

Open a pet on your profile and choose **Add a photo**. A file becomes a photo post for the chosen readers after confirmation. Reusing an existing post keeps its audience. A restricted album entry is encrypted only for readers of the pet, photo and relevant membership. Each caregiver can add or detach their own posts. The person who created the pet can also remove public album entries. A new upload and its album entry are separate writes. If interrupted, choose the existing post to finish.

Narrowing either a public card or a public photo converts the author’s album links to encrypted references in the same write. Changing to public never automatically exports a private association. The [public album extension](docs/app/pet-photos.js) uses `social.302.pet-photos.v1` with signed LLAP app records. An add carries `{type:"add",card,post,member,after}`. The card and post are signed event IDs. The member field is the card ID for its creator or a current accepted caregiver offer ID for the photo author. A removal carries `{type:"remove",card,post}`. To suppress concurrent duplicate adds, `after` must be null with no valid removals, otherwise the base64url SHA-256 digest of the UTF-8 string `302.pet-photos.removals.v1`, LF, then all active authorized removal IDs for this pair sorted in ASCII order and joined with LF. Rejoining a pet requires adding the photos again. The shared history includes the original photos and the associations. Local mute, hide and review preferences filter previews separately.

## Conversations

For a small group, open **Messages → New group** after linking. Each participant can link through a different person. Choose the people explicitly. Returning users can jump straight into an unread conversation from an empty feed. The count on Messages excludes muted or paused conversations. Visible, successfully opened incoming messages are tracked by signed ID, including late arrivals. Links starting with `https://` or `http://` open on request, with no automatic preview fetch.

Choose **Find** in a chat to [search this conversation](docs/app/chat-find.js) on the current device. A search reads up to 160 entries at a time and shows up to 20 matches. There is no stored search index. Search results never open media. Quoted replies, matches and the unread count return to a page of up to 40 messages. An earlier message is available for quoting only when it belongs to this exact group. On narrow screens the chat uses the [visible viewport](https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport) so the composer can move with the keyboard. **Chat controls** reveals the options when vertical space is short.

When someone new links up, open the list of people above the conversation and choose **Add people**. Review the expanded group and keep or change its name. This makes a separate conversation when you first send to that set of people. Earlier messages and unsent drafts stay with the original group. Reusing an exact membership returns to its existing conversation.

Use **Messages** for both direct conversations and groups of up to eight people. Switch between a short message and a letter with a subject as you type. Each exact group has a distinct draft, reply history and local reading position. The draft is encrypted in the profile after a short pause or when leaving the conversation. Unread counts sync across your own devices. Optional encrypted read receipts go to the conversation. New messages use [LLAP encrypted mail](docs/protocol/protocol.md#message-protection). The group name, text, subject and reply reference are inside the envelope. Message addresses, recipient keys, sender, timestamp and approximate length travel with public history. Either participant can save a copy. There is no forward secrecy.

A message can have multiple [encrypted reactions](docs/protocol/protocol.md#message-reactions) per person. Tap a count to join or leave it. The smile opens the list of names and choices. Custom emoji, short labels and stickers stay in the exact conversation while in use. The client samples the first five seconds of a GIF and sends a bounded copy of the pixels once. Reusing it sends an encrypted reference. Removal changes the current count and picker, leaving prior signed history intact.

**Voice note** records up to 30 seconds and **Photo** prepares a JPEG and asks for a description. Each uses [encrypted mail with a 168 KiB media limit](docs/protocol/protocol.md#photos-and-short-voice-notes). Original filenames and camera metadata stay off the wire. The [recorder](docs/app/capture.js) checks [browser support](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/isTypeSupported_static) and can stop early for size. The sender reviews the result before sending. Photos and voice controls appear inline by default. Audio waits for a tap. **Settings → Chats and sharing** can switch back to opening attachments manually on this device. Clients can differ in which audio formats they play. Add an optional transcript. Unsent attachments are temporary, separate from text drafts and absent from device sync and backups. Media takes space on each replica, even for people who cannot read the messages.

Paste or drop one screenshot into the composer for the same review. Plain text and link pastes keep working normally. Tap the picture to enlarge it without saving a file. The viewer releases its temporary URL on exit or when access is lost.

For an invitation-only pilot, enable [separate encrypted file storage](https://github.com/david-andrew/llap#keep-pictures-and-recordings-out-of-the-shared-history). When offered, the sender sees **Load on request** preselected with the service’s storage period. These files load on tap unless the recipient turns on automatic downloads of temporary files from the original service. Search results and inbox previews never fetch them. The service sees each request. Descriptions stay readable after expiry. Profile backups include the encrypted references, without the temporary file bytes. **Keep with chat history** includes the file in the usual signed record. Readers need an updated client to open temporary files.

The [pilot sizing test](tests/pilot-space.test.mjs) measures actual encrypted records in Chromium. Its illustrative daily total for the entire group is 30 short messages, 10 links and three pictures. With one device per person, the three-person sample added about 0.31 MiB per week to shared history when using references and 4.6 MiB with inline pictures. For six people the estimates were 0.45 and 4.7 MiB. A separate 90-day file store would hold roughly 31 MiB of ciphertext in this example. Other activity, extra devices and database overhead all cost space. These estimates cover one conversation only.

The app checks current paths between every pair before opening or sending. A block or lost path can make a group unavailable. An earlier recipient may keep a readable copy. With manual exchange, sending saves the entry until you share an update. A relay receipt confirms publication to that relay. Neither action confirms a recipient read the message.

The optional event relay supports [local capacity reports and reserved space](https://github.com/david-andrew/llap#know-when-the-relay-needs-more-room). Run `REPORT_SECONDS=60 node server.mjs --relay` for aggregate reports during local testing. The pilot budgets 20 MiB of event JSON and 25,000 records on the relay, with the final 5% reserved for cuts, device revocations, removals and report withdrawals. Matchmaking runs separately. A single browser refresh accepts up to 24 MiB across all pages. If this device can’t save an update, conversations pause until a complete refresh succeeds. If a reply goes missing after a write, the app checks for the same signed ID before telling you to retry.

Choose **Who can read this?** for a list of receiving devices, including your own. The app compares them with the last message you sent in that conversation or the list you saw when you opened it. A newly added receiving device, apart from the device you’re using, prompts a review before you send a message, prepare a file or start a call. Review returns to your draft. You can also compare [device words](docs/guide.html#device-words) in person. They identify a public key binding. This check depends on the updates available here and cannot detect a copied key.

### When the shared computer slows down

An invitation-only service can [share its status](docs/protocol/protocol.md#service-status-and-help) with active members. **Settings → Sync and servers → Service status** explains what can wait and who can help. A small notice also appears at the point of use. A volunteer can opt in on the original organizer device and acknowledge a problem for up to two hours. The service can misreport these details. A name never opens a conversation without a current path.

The [two-browser test](tests/service-status.test.mjs) exercises pressure and recovery while someone is typing, choosing a picture and recording a voice note. A blocked send needs another explicit tap. Follow the [group guide](docs/guide.html#status) if the service disappears altogether.

### Opt-in chat alerts

An invitation-only operator can enable [generic Web Push](https://github.com/david-andrew/llap#offer-optional-chat-alerts). From a conversation, choose the bell to see what this shares before allowing notifications. The choice covers the exact people on this device for 90 days. **Settings → Chats and sharing → Chat alerts** lists selections and lets you turn them off. Other devices start without alerts. No browser permission prompt appears at signup.

The [worker](docs/sw.js) never decrypts a message. It displays fixed local text and routes a click to Messages, preserving an open draft or unlock screen. The service knows the push endpoint and selected chats. The browser’s push provider learns timing. [Read the limitations and phone setup](docs/guide.html#alerts) before use. Tests use an isolated notification harness and a simulated provider. Test the actual device, provider and relay independently before counting on delivery.

### Delivery through email and other apps

For manual delivery, choose **Send via another app** after saving a message, letter, photo or voice note. With automatic delivery on, look under **Chat details**. Review the audience and prepare one [encrypted update](docs/protocol/protocol.md#encrypted-delivery-through-another-channel) for everyone else in the conversation. It contains the entire signed public history. Individual messages inside retain their own encryption. Drafts, follows and device secrets stay out. The carrier can see recipient slot IDs and approximate size.

For repeat exchanges, **Prepare just the changes** skips history previously supplied by every receiving device. The sender keeps up to 128 record IDs per slot for the last 64 slots inside the encrypted profile. These hints are excluded from device sync and forgotten on restore. Clear them in **Storage and backups → Storage space → What takes up space?**. If a device no longer has the required records or runs an earlier client, prepare the full file instead. Both formats require the same consent.

Recipients open the same attachment under **Messages → Open a message file or code** or paste its text. A small update also fits a QR. The browser checks current paths within the group before accepting it. Reopening an update does not duplicate messages. 302.social never selects a carrier or sends SMS. The [system share menu](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share) appears on supported devices only after a separate tap. File downloads and copy and paste work independently.

**My network → Invite someone** shares a short message and the website address. The link contains no account details or invitation codes. Only an organizer can create one-use group invitations with **Settings → Invite a friend**.

## Sync a phone and computer

When linking your own devices on 302.social, leave **Keep my devices in sync** checked. If you paired before this feature, sync turns on the next time you unlock each browser, unless you chose to keep it off. The devices do not have to be open together. Your existing posts, pets and other profile changes merge, even if you edited both copies. Your own posts appear immediately without advancing the rest of the feed. Do not restore a backup to set up a second device.

In **Settings → Devices → Sync my devices**, **Waiting for pickup** means the encrypted update is ready for pickup. **Saved on both devices** means the other client returned the matching receipt after saving. Keep the sender unlocked until the first status. Open it again after an interruption or if more than seven days pass. A closed browser does no work. Delivery to friends is separate.

[Automatic sync](docs/app/inbox.js) uses the optional [LLAP device inbox](docs/protocol/protocol.md#asynchronous-device-inboxes) on browser-only profiles. The [small hosting service](sync/README.md) stores one encrypted update in each direction until pickup or expiry. No passphrase, private signing key or historical content keys are sent. Hosts see timing, network addresses, opaque capabilities and sizes. The service cannot recover your account. Keep separate backups.

The application payload contains a random per-enablement `welcome` and `preferences` in the private device format with an empty historical key list. A new welcome requests a response even from an otherwise unchanged browser. Encrypted local transport hints track the current upload, its expected receipt and confirmed history. After a verified, durable merge, a recipient returns only that packet’s random receipt. The next update can skip known predecessors. A missing base requests a full replacement. Receipt hints cannot add records to local history. An older update cannot replace newer local posts or draft branches.

Each browser controls its own participation. Turning it off stops that browser's requests. Other active devices can still leave updates for it. When the original removes an active device, it tries to replace its waiting upload with a signed stop. A lost device can retain earlier copies, ignore a stop or miss it entirely. Share the signed removal with contacts. Restoring a backup or switching services clears sync permissions. A shared relay already supplies its own public history. Use direct or manual device updates for preferences there. The demo and independent site copies do not contact the hosted inbox. Self-hosters can [configure their own](sync/README.md).

## Direct connections

In **Settings → Chats and sharing → Calls and direct connections**, expand **Share updates directly** if shown. Turn on direct connections to catch up while both browsers are open and unlocked. The browser uses the [LLAP optional live transport](docs/protocol/protocol.md#optional-live-transport). It signs the session descriptions, verifies authorized keys against its own graph and checks ongoing reachability. The connection service helps browsers find each other. It never hosts a 302.social database. Each connection uses a persistent device room with a separate random reservation key. The optional public STUN service sees your address. No paid TURN fallback is enabled. Direct connections can fail behind some routers or on restrictive networks. The [manual exchange](docs/guide.html#live) still works.

Two browser-only clients exchange inventories and missing signed records. They share all public history. A server-backed client uses its chosen LLAP relay for public history. The app caps parallel dials at four, live links at sixteen and checks a rotating set of direct contacts while online. There is no guarantee that every device receives every change. Locking a profile ends direct connections until the next unlock.

**Settings → Devices → [Sync my devices](docs/guide.html#device-sync)** is separate from contact sharing. Choose **Other ways to sync** for direct device sync while both browsers are open. With only direct device sync on, [connection policy](docs/app/device-sync.js) accepts only the same profile’s other active keys. Both devices must opt in. A manual private update can also include keys for older conversations and restricted posts.

### Message delivery between browser profiles

The [outbox](docs/app/message-inbox.js) uses [LLAP conversation delivery](docs/protocol/protocol.md#asynchronous-conversation-delivery). Sending saves one outstanding message ID per addressed device in the same encrypted write as the message. A new send replaces the waiting packet with a cumulative signed prefix through that send. Earlier public records and message metadata travel to the recipient. Private device preferences, drafts and login secrets never enter the packet. A verified meeting or receipt can reduce the next upload. A missing base requests a full prefix on the next sender check.

A visible, unlocked browser checks a rotating selection of reachable slots, favoring the open conversation. It rechecks on returning to the app. Pickup requires the two devices to know each other’s active slots and have a current path. A new device or path can need a separate network update first. Larger networks and service throttling can increase delays. An interrupted upload retries from that same device. Waiting packets expire after seven days. Delivery confirmations cover storage on at least one device per person. A single check means ready for pickup, two mean delivered and teal checks mean seen. No push notifications use this channel.

**Online** shows a recent signed signal from an unlocked, visible device. Under **Settings → Chats and sharing**, choose who can see you on this device. The default is **People I know**. You can choose nobody, in-person links only, two or three steps, or the whole reachable network. No follow grants access. The [online indicator](docs/app/presence.js) uses ordinary inbox checks and existing WebRTC sessions. It expires after 35 seconds and never enters the history. Large networks, suspended tabs, inaccurate clocks or delayed checks can leave gaps.

[Seen receipts](docs/protocol/protocol.md#optional-seen-receipts) default on for automatic delivery and hosted groups. Each device can turn them off under **Settings → Chats and sharing** (under **Message delivery** for the automatic inbox). The browser batches exact visible IDs for the original conversation. It waits for letter text, counts the message containing an attachment independently of opening or playing it, and skips previews, searches, hidden tabs and pending device reviews. The encrypted receipt travels like a message with public conversation metadata and a network update. Hosted groups use an encrypted `social.302.content.v1` share with `kind` set to `seen` and the same targets and roster so the host does not trigger a chat alert. Only current participants can interpret receipts. Each profile counts once. A missing receipt is inconclusive.

### Confirm a live message arrived

**Calls and direct connections → Confirm delivery** is off by default on each browser-only device. It sends [a private confirmation](docs/protocol/protocol.md#optional-live-save-confirmations) to the actual signing device only after a new message from that connection has been verified and saved in IndexedDB. This works for direct and group messages, letters, photos and voice notes. The optional channel carries only the event ID. Read receipts are separate and default off for direct-only chat.

**Saved here** means the device has a copy. Select **Delivered** or the group count to see which recipients' devices reported saving one. Count a person once across their devices. A peer can misreport, and a missing receipt is inconclusive. Other carriers, indirect transfers, older versions, an interruption or a busy connection can all deliver a message without a receipt. Each connection tracks up to 64 recent offers in each direction. The sender keeps confirmations for at most 256 messages in memory until the profile locks or direct connections are turned off. They never enter the log, backup or device sync.

### Voice and video

Use [the call controls](docs/guide.html#calls) from an individual or group conversation. On 302.social a linked browser with automatic message delivery listens for calls while unlocked. The existing rendezvous service handles setup, with STUN enabled by default. Browsers prefer a direct media path. For calls, the adapter also accepts temporary TURN access from the configured room host on port 3478. The relay can forward encrypted packets when a direct route fails. Disabling cross-network help removes those ICE servers. A call by itself exchanges no public inventory, history, attachments or private device updates. The caller picks one connected device per profile. Each pair establishes a direct connection and checks its current graph before joining. A control exchange binds the exact group to the call. The browser does not request a microphone or camera for incoming invitations. It attaches a local track to a peer only after local consent and a direct join for the same call. You can answer with voice, add or remove video, mute and continue writing while the call is active. The call bar stays visible when the panel closes. No call history is published.

A group of eight can require 28 separate peer connections across the group. Devices with limited uplink or processing power may need voice only. The original caller leaving ends the whole call. Incoming invitations are limited to current paths, can be restricted to direct links or turned off per device, and expire after 45 seconds. There is no background ringing on a closed site.

### Capacity

On invitation-only services that report space, **Settings → Storage and backups → Storage space** shows separate meters for the shared history and this browser. The app warns at 80% of the service’s ordinary write limits. The last estimate may be out of date. Check with the operator before the group runs out of space.

Each browser shows session counters in **Calls and direct connections → Connection details**. These stay local. To check the shared host, pipe a bounded export of its existing hourly summaries to `node scripts/capacity.mjs`. The tool retains only aggregate counts. It reports the busiest sampled fraction of either the connection or stored room limit across **all** users of the service. Use actual server limits when they differ from the defaults. For example, `MAX_CLIENTS=2000 MAX_ROOMS=100000 WARN_PERCENT=70 node scripts/capacity.mjs < summaries.txt`. Exit code 0 means below threshold, 1 means review capacity and 2 means no matching samples. These defaults are early warnings. Hourly samples can miss shorter spikes, and low utilization says nothing about bandwidth, media connectivity or the share due to 302.social. Review busy responses and waiting clients as well. Sustained pressure warrants a dedicated endpoint.

## Check-ins and reports

**My network → Explore your paths** shows who is nearby, how many people would remain in reach after the loss of any one direct link, and where an additional in-person meeting could help. Before you remove a link, block or unblock, a [local preview](docs/guide.html#paths) checks for remaining routes and changes to individual and group conversations. No proposed change goes on the network until you confirm.

**My network → Check-ins and reports** lists new reports, old direct links and the reports you can withdraw. Open a profile to see [the paths and any common intermediary](docs/protocol/protocol.md#separate-paths-to-reporters). A direct link is one opportunity to check something in person. Separate paths can still lead to people acting together.

Open a report reason and choose **Preview a new link** to compare routes. Suggestions require a real increase in the number of separate paths to different reporters for that reason, excluding the subject. The preview skips muted profiles and those with active reports in your network. It signs nothing and contacts nobody.

The optional pause folds feed posts and message previews when one to four disjoint paths lead to unreviewed reports of the same kind. It starts off. You can open the post, see the full conversation or mark the current reports reviewed. Review receipts, 30-day reminder deferrals and this preference sync privately across paired devices. Reports, withdrawals and blocks are public. Withdrawing a report keeps blocks in place.

## Consensus and translations

Open **Explore → Consensus** to search claims, sources and objections. A post or reply can have its own claim. Every counterargument has its own tally. Responses are public and revisable. The app shows counts, uncertainty and how responses reach you. You can filter by the number of contributing first links. The same extension supports reviews of current reports, without automatic moderation.

Use **Explore → Translations** for the volunteer queue. Try two versions of the Yosemite post in the sample. A source can have requests in any supported language tag, multiple translations, a translator’s note, acknowledgments and user-defined review criteria. Each criterion is a separate discussion. Reading preferences stay with the protected profile. See the [guide](docs/guide.html#agreement) and [LLAP extension definitions](docs/protocol/protocol.md#consensus-extension).

## Shared tools

Open **Explore → Tools** to find or make a shared list. The sample network includes a repair café signup. Reuse a template or ask your own questions with short answers and multiple choice. Every contributor controls one entry on each list. **My entries** lets you withdraw an answer after a list closes or you lose a link. Pins are private and sync between your devices.

The [LLAP tools extension](docs/protocol/protocol.md#shared-lists) carries signed data only. Clients supply all behavior. The list ID is the signed definition’s event ID. Another app with the same signed history can read and contribute to that list. See the [JavaScript example](https://github.com/david-andrew/llap#shared-tools). All entries and edits are public, including withdrawn versions.

## Without a connection

The app saves itself in the browser the first time it’s opened and keeps working without a connection. If the download fails, the app tries again the next time it opens or the connection returns, and Home shows a line with **Save it now** until the copy is complete. **Settings → Storage and backups → Offline copy** shows the current state. The service worker keeps a fixed set of public app files. The profile, drafts, key material, third-party writer pages and relay responses stay outside that cache. **Save it again** retries an incomplete public download. The browser decides when to offer [installation](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Trigger_install_prompt). A browser may clear the app or its data, so keep backups.

### Update one tab

Open **Settings → Help and updates** to see the version running in this tab. Choose **Check for updates** beside it to request a fresh check. The new version number appears separately when the download completes. After the [update](docs/guide.html#app-updates) is ready, **Reload this tab** respects the [sign-in setting](docs/guide.html#automatic-lock) for this browser. Finish calls and unsaved work first. Other windows can stay open.

The [service worker](docs/sw.js) activates after saving the complete public bundle. New navigations use it immediately. Older windows keep their assets while in use. A local cache records temporary browser window IDs and bundle names so a worker restart preserves those assignments. On subsequent visits the worker discards obsolete assignments and unused app bundles for its own scope.

## With JavaScript off

The HTML sample feed includes topics, two Spanish translations and nested discussions. The [guide](docs/guide.html) and [protocol](docs/protocol/protocol.md) work without scripts. An author can choose **Post options → Save a reading copy** to share just their own post as standalone HTML. It includes their display name and any attached photo. No keys, network history or replies are exported. A reading copy cannot verify a signature or show later changes.

Opening a personal feed, creating an identity, checking links and reading encrypted messages require local code. GitHub Pages has no access to your keys or personal feed.

## Check or restore a backup

Keep your site data if this browser cannot open its storage. **Try again** on the welcome page preserves an invitation in that tab. A locked tab reads the latest saved copy of the same profile when you unlock it. Before saving new credentials, the app tests that it can reopen the encrypted keys with the current browser. This check cannot recover a forgotten passphrase or predict a device failure.

Use **Settings → Storage and backups → Back up profile → Check a backup file** on the device that created the backup. This opens the file locally, checks its passphrase and signed events, then compares the signing history, preferences, saved pages and drafts without importing them. If everything matches, **Remember this check** saves a private reminder on this device. New signed changes, changed passphrase protection or updated private content make the reminder stale. A download alone never counts as a successful check.

**Settings → Storage and backups → Storage space** shows the size before local encryption and how many signed records a complete exchange would carry. The client warns at 80% of 24 MiB or 25,000 records. Additional encryption and file wrapping can make a transfer reach its limit sooner. Some browsers support [persistent storage](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist). The app requests permission only when you choose it. Keep an independent backup even if the browser agrees.

On a replacement device, **I have a profile → Restore from a backup** starts read-only. Choose **Check with a contact** to import a recent signed update from another trusted device or a linked contact. [Compare the latest actions](docs/protocol/protocol.md#restoring-a-signing-key) and confirm the old copy is out of use before resuming publication. A peer can have stale or incomplete information. Revocations and conflicting histories can leave a restore read-only. Restoring does not disable a stolen key. A stolen original calls for a fresh profile and fresh links. Direct connections and private sync stay off during recovery.

### What a longer history costs

The app still downloads a single portable, encrypted version-one backup. Locally, [device history](docs/app/device-pages.js) keeps complete runs of roughly 128 KiB of signed events in separate encrypted IndexedDB entries. The encrypted index binds each run to the profile, position and signed history. A new draft replaces the preferences and short unfinished tail. New pages and the updated index commit in [one transaction](https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/transaction) with the strict durability hint. A fresh unlock still checks every signature and checkpoint. Forgetting a profile removes all its pages.

The app reads the previous one-record layout and moves larger copies over on their next save. Older builds cannot read the new local layout. Keep a separate backup before downgrading, clearing the browser or moving devices. Reload older tabs before editing the same profile there. Browser storage can still be evicted.

For a local exercise, set `CHROMIUM_PATH` to a Chromium executable and run `HISTORY_DAYS=180 PROFILES=8 node --test tests/profile-history.mjs`. This creates disposable profiles, 43 short encrypted messages per simulated day, five draft saves and five new messages. It checks the restored history, draft and latest reply in a fresh unlock. The two settings accept 1–180 days and 3–8 profiles. It runs on loopback, excludes internet delivery and uses no real profiles.

## Remember this device

Open the [device guide](docs/guide.html#unlock) on the phone or laptop you plan to use. **Check this browser** asks the browser about built-in verification and support for unlocking encrypted data. It works without a profile and only runs when selected. A browser can support a feature even if the chosen key doesn’t. Complete setup and use **Try it now** to check that specific login.

Under **Settings → Devices**, name each device and open its [sign-in methods](docs/guide.html#unlock). A device here means one stored browser profile. **Settings → Sign-in and lock → Automatic lock** changes just this browser. The default asks for an unlock on every new tab or reload. On a phone, **Lock when I switch away** also locks on the browser’s [hidden event](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event). Enable **Remember this device** separately to use the screen lock. The operating system decides which verification method to offer.

**Stay signed in** requires an explicit choice and the current passphrase. It works across tabs and browser restarts. Choose 1, 5 or 15 minutes, 1, 2 or 8 hours, or manual locking. The suggested two hours run from the last interaction in any signed-in tab. Reloads, background network activity and notifications do not count. Browser scheduling can delay an idle lock, so use **Lock 302 now** before handing it to somebody else. Changing a passphrase ends the current saved sign-in. A signed device lock also turns off the preference.

The [temporary login](docs/app/vault.js) uses a separate non-extractable AES-GCM key and an encrypted copy of the identity in [IndexedDB](docs/app/store.js). The browser does not store the entered passphrase. The encrypted copy is bound to the browser’s current profile, password record, settings revision, timer, service and login ID. A separate last-use record keeps typing and scrolling from rewriting the key. No temporary key, grant or activity timestamp is included in a backup or device update. Closing every tab suspends cleanup. [The app checks expiry](docs/app/session-lock.js) on next use before opening the profile and again after any relay check.

**Limits.** Anyone with access to this browser can use an active sign-in. A [non-extractable Web Crypto key](https://www.w3.org/TR/webcrypto/#cryptokey-interface) can still be used by scripts running on this origin. There is no guarantee of hardware protection, tamper-proof time, scheduled deletion while the app is closed, or erasure from disk snapshots. Shared devices should keep the default.

[Quick unlock](docs/app/device-unlock.js) asks a platform authenticator or a separate key for user verification and a [WebAuthn PRF](https://developer.mozilla.org/en-US/docs/Web/API/Web_Authentication_API/WebAuthn_extensions) result. A fresh assertion checks the signature, challenge, origin, site, credential ID, user presence and verification. An optional setting accepts only credentials the authenticator reports as ineligible for backup. This cannot establish a physical computer’s identity, measured boot, its disk encryption, hardware key storage or the identity of a person. No manufacturer attestation is requested. Older registrations have no saved verification key and show unknown sync status. Remove and enroll them again to use the new checks.

If registration succeeds but the provider cannot supply the encryption output, a separate, explicit choice can instead create a non-extractable browser key. First verify a fresh signed assertion for that specific registration. The app requires a new verified assertion to use this method, including for sensitive actions. Unlike a provider-derived key, the browser key can be used by code in the origin independently of the authenticator. The app explains this tradeoff before saving. A failed unlock never switches methods automatically. Backups and device transfers omit both kinds of method.

Up to five methods can wrap the same local vault key. Adding or removing one requires the current passphrase. Removing it drops that local wrapping, leaving the provider’s credential and any earlier copies intact. Device updates use `302.private/4` through `302.private/6` for a [limited summary](docs/app/access-methods.js) of the sending device’s methods, sync eligibility and automatic lock setting. A summary describes the policy, never whether someone is signed in right now. Only a newer revision from the same device can replace a report. The list can be stale or inaccurate. It cannot change another device’s settings. Update both clients before pairing or private sync.

## One profile on multiple devices

Choose **I have a profile → Link this device** on the new device and **Settings → Devices → Add device** on the original. Scan the new screen’s code, tap **Compare words**, then scan the approval back or use the Wi-Fi option. Compare each set of eight words before confirming. Your password manager can fill the existing 302 passphrase. This sets the passphrase independently on this browser. The new device generates its own keys. The original authorizes them and retains authority over profile changes, blocks, link cuts, account proofs and device management. Keep a current backup of the original. [See the steps and recovery guidance](docs/guide.html#devices).

If the original uses a service, it can include the address and whether access requires an invitation. Compare the address on both screens. The new device asks whether to connect or stay local. An invited device uses its own grant to connect, without another invitation. Keep the address unchecked for a client that needs the older manual setup.

When included, the encrypted approval carries a `302.approval/1` object with `service` (canonical origin and a boolean `restricted`) and `preferences` (the ordinary versioned private data). This is a 302.social convention inside LLAP's opaque application data. The address is absent from device requests, grants, public updates and subsequent private sync. It carries no invitation, credential or permission to invite others.

A browser-only original can instead suggest automatic sync in a `302.approval/2` object with `automatic: true` and `preferences`. This carries no arbitrary endpoint. Each site configures a fixed address and each device shows its own choice. Update both browsers before pairing.

To add a device on shared Wi-Fi, scan the request on the original device, compare and approve, then scan the original device’s reply on the new device. The encrypted approval travels directly over the data channel. Compare the final words before installation. Copying the plain request text or sending the request file skips local setup.

If local setup fails, send the encrypted approval file or choose **Connect online → Receive directly** on the new device. On your original, opt in to an automatic return with the grant or choose **Connect online → Send directly** afterward. This [optional WebRTC transfer](docs/protocol/protocol.md#direct-approval-return) uses a dedicated data channel and does not turn on ongoing direct connections. It carries the same encrypted file you can open manually. A delivery receipt opens the second comparison. If you stop halfway through, use **Remove unfinished device** on the original.

For manual sync, send a private update in each direction. Public history merges by signed event ID. Private updates include preferences and drafts, with an independent counter for each entry, a stable device ID to resolve ties and a version for deletions. Private updates never turn on direct connections, select a relay or copy long-term secrets. You can include individual keys for older encrypted mail. Legacy direct messages remain on the original. Two profiles using a relay must explicitly select the same relay. Once devices share a grant, other people can address new mail to both devices.

**Review drafts** preserves independent edits from different devices, including a deletion concurrent with an edit. A single continuation updates an idle editor automatically. Choosing a version or combining compatible texts saves a draft without sending it. A later sync carries that decision to the other device. Each device should edit a given conversation in one tab at a time.

The [draft merge rules](docs/app/drafts.js) apply to the encrypted 302.social application data only. The reader accepts `302.private/1` through `302.private/6`. Writers use v6 only for stay-signed-in or lock-on-hide settings and idle timers longer than an hour. Without a sign-in summary, writers use v2 for draft history from multiple devices and v3 for any post or reply draft, including its deletion. Update both clients before exchanging those files. An older reader rejects the new format. A v1 draft is one edit with no known predecessors on other devices, so a first sync may ask for review.

In v3, `post.<id>` uses a random 32-byte identifier in unpadded base64url and holds text, topic, place, alt text and a boolean photo flag. `reply.<id>` uses the exact post or reply ID and holds text only. Message drafts still use the conversation roster. Publication removes only the revision being sent and only when the exact signed record reaches the local history. A conflicting edit stays available for review.

The existing preference tuple `["drafts", roster, value, counter, slot]` holds the preview. In v2 a sixth item can list other devices as `[slot, counter, value]` for a concurrent edit or `[slot, counter]` for a superseded edit. Null is an explicit deletion. Keep the greatest counter per slot. At equal counters, superseded wins and different active values are inconsistent. Editing consumes only revisions the writer has seen and advances the local counter beyond their maximum. Display distinct active values for review. For a stable inbox preview prefer a nonempty value, then the greatest counter and finally the greater ASCII slot. No draft enters public history.

Remove a lost additional device on the original. Share that public update promptly. Other people must learn about the removal before they can honor it. You keep the accepted history up through the last change seen on the original. If the device signed conflicting updates, removal discards that device’s stream. The app cannot remotely erase someone’s copies.

## Device loss

Choose a direct contact in advance under **Settings → Devices → Sign-in methods → Who can lock this device?** The [one-use permission](docs/protocol/protocol.md#one-use-device-locks), a request to use it and any cancellation are public. Check with the person through a separate channel before acting. The [guide](docs/guide.html#lock-help) describes the options for both people.

The helper sees **Help lock a device** on your profile. Both views show the same device number, counting every grant on the original signing chain, including removed devices. Private names stay in encrypted updates. The sign-in panel checks the signed history in the other device’s own update before merging it with local records. A request appearing in that history can show that the other device knew about it. It cannot prove that a lock took effect.

The original can also ask a linked browser to lock or remove one method. New enrollments add an independent random removal ID to the private v5 summary. A signed removal publishes that one reference. Earlier methods with no reference can be removed locally or by requesting a lock of the entire linked device. A [received lock](docs/app/remote-lock.js) drops the relevant local wrappers and requires a new unlock. A lock cannot remove a provider’s credential, delete copies someone already made, disable the passphrase or replace a signed device revocation.

Adding or removing devices, choosing helpers and requesting a lock require a fresh unlock. The helper confirms with their own sign-in method. For profiles using a service, both quick unlock and automatic reopening require a successful refresh. A passphrase can still open local data while offline. Explicit service denial after a linked device has connected locks the open session, preserving local data. Denial alone cannot establish revocation. Signed changes need to arrive through public updates, including on browser-only profiles. Offline clients, a relay withholding updates or a modified client can prevent enforcement.

Open **Settings → Devices → Lost a device?** to remove a linked device on the original. If a friend’s original may be compromised, check with them another way, then choose **Receiving devices → They lost a device** on their profile. Review the public block and its effects. You can leave the old profile blocked, meet their replacement and start a fresh conversation. No signed record identifies one account as a replacement for the other. Timing and names may still suggest a connection.

New passphrases accept 16–1,024 Unicode code points. Let a password manager fill the new-password field or ask for 5–8 random words (six by default). The generator uses the local [EFF Long Wordlist](https://www.eff.org/dice), [Web Crypto randomness](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues) and rejection sampling. These are private words, separate from the public meeting comparison. Input is preserved exactly. Earlier passphrases still unlock existing vaults. **Settings → Sign-in and lock → Change passphrase** updates this device and retains its quick unlock methods and history. Old backup files keep their previous passphrases. Save a replacement after changing yours.

IndexedDB stores the keys encrypted with AES-256-GCM using a passphrase-derived key (PBKDF2-HMAC-SHA-256, 600,000 iterations, 16 random salt bytes). Optional quick unlock works only with the stored local copy. Keep a fresh encrypted backup separate from your passphrase. A stolen backup can be guessed offline.

To replace a device, use **I have a profile → Restore from a backup**. A full backup carries your encrypted history and preferences. Get current updates from friends before writing. Use one active copy of a signing key. Conflicting signed versions can freeze that profile. If your original device is compromised, a backup cannot disable it. Ask friends to cut the old link, make a new profile and meet again.

## Troubleshooting with permission

### Ongoing delivery checks

For a missing message, [delivery checks](docs/guide.html#delivery-checks) share one encrypted summary per consenting browser. Give each device its own private invitation. Use Node.js to run the [viewer](scripts/delivery-viewer.mjs) outside the website. Replace `phone` with a fresh local label for each invitation.

```sh
node scripts/delivery-viewer.mjs new phone
node scripts/delivery-viewer.mjs link phone
node scripts/delivery-viewer.mjs read phone
```

The first command creates a dedicated viewer key in `~/.local/state/302.social/delivery/` with owner-only permissions. Keep it out of repositories. The second prints the same invitation again. Confirm the eight words with the person sharing via a trusted channel. The third reads the latest summary on demand. No browser profile, listener, account keys or server changes are required on the viewer. Anyone with the invitation can replace the encrypted packet, so treat reports as hints and never as proof of identity. The viewer cannot control the app. Stop from the sharing bar. A fresh invitation needs a new approval.

Open [302.social/debug/](https://302.social/debug/) to see a local report, review a helper’s QR code or paste an invitation. Opening the page alone starts no sharing. Use `ongoing` instead of `new` to request an ongoing timeline. The user reviews the duration and confirms once in that browser. An existing timed invitation always stays timed.

```sh
node scripts/delivery-viewer.mjs ongoing tablet
node scripts/delivery-viewer.mjs collect tablet
node scripts/delivery-viewer.mjs history tablet
```

Run `collect` periodically on a trusted machine to save distinct encrypted snapshots. Collection and history reads prune the local archive to 128 snapshots from the past seven days per invitation. The key is on that same machine. Protect access to the computer and keep the invitation private. Use `read` for current status. A quiet collector does not prove a device is online.

The unlocked browser sends the [closed numeric and enumerated report](docs/app/delivery-report.js) in an LLAP envelope with a separate purpose. Changes are coalesced for at least five seconds after an upload. A visible tab refreshes the summary every five minutes. The service sees IPs, sizes and times. One summary stays for up to seven days after the last upload. A helper can retain copies. Timed summaries expire within 30 days. Ongoing sharing also includes up to 128 fixed action and error codes from the past seven days, timestamped by the sending device. Its history is batched into encrypted browser storage. Abrupt tab closure can lose the last batch. Sharing stays local to the device and ends on Stop sharing, restore, a move to a hosted service or switching to Private. An offline device or outage can leave a stale summary. Check its timestamp first.

Inbound counts messages in current conversations. Outbound counts classify the latest message written here per conversation. Saved here includes expired pickups and messages that might have travelled another way. Activity times and error categories cover the current unlocked session. A report from the recipient cannot identify an unsent message on someone else's device.

### Temporary troubleshooting

[Local recording and live help](docs/guide.html#troubleshooting) are off by default. Open the [viewer](https://302.social/#diagnostic-viewer) in a separate browser. Its public address and expiry are in the link fragment. The person reporting must approve that address and can stop from the recording bar. Do not send a viewer link you received to someone else. Compare the displayed code over a channel you trust.

[Diagnostic events](docs/app/diagnostics.js) come from a fixed vocabulary with coarse browser information and bounded numeric state. There is no free-text logging API or remote command channel. Recording uses session storage for up to 200 entries in 30 minutes, including lock screen activity. The report can survive a reload. Closing the tab ends live delivery. Expired data is discarded when the application next runs. A receiver can retain copies. The browser may restore a closed tab, so stop explicitly on a shared machine.

The [transport](docs/app/diagnostic-channel.js) uses the [temporary LLAP channel](docs/protocol/protocol.md#temporary-troubleshooting-channel) with fresh keys, no account access, and no media. The viewer pins the first reporting stream for reconnection. Anyone who has the link can offer a report, so it proves no account identity. The sender accepts no viewer commands. The signaling service and peer can learn network addresses. Direct connections can fail behind network restrictions.

## Checks and sources

The cross-origin test needs the adjacent LLAP example and the OpenSSL CLI. It creates an ephemeral certificate for two loopback origins and accepts that key only in a disposable headless browser profile.

```sh
node --test --test-concurrency=1 tests/*.test.js
CHROMIUM_PATH=/path/to/chromium node --test --test-concurrency=1 tests/*.test.mjs
```

The browser tests start isolated, muted, headless profiles with fake camera input. The asynchronous sync tests also run a disposable loopback service with Python 3.10 or later. Run `python3 -B -m unittest discover -s sync -v` for the independent service tests. The optional relay and independent app tests run when the LLAP repo is next to this one. Set `LLAP_CHECK` to the path of the [standalone C verifier](https://github.com/david-andrew/llap/tree/main/c) to check a manual browser response with it. Set `RENDEZVOUS_PATH` to a local executable implementing the [room adapter](docs/protocol/protocol.md#room-adapter) and its test server interface (`PORT`, `ROOMS` and `MAX_CLIENTS`) for real WebRTC tests. They use a temporary room database, redirect matchmaking to the local test server and disable external ICE services. Setting `SNAPS` to an existing scratch directory saves test screenshots. Real cameras, authenticators and phone installation still need physical testing.

* The exact LLAP revision is in [revision.txt](docs/protocol/revision.txt). Maintainers can compare the files with a sibling clone using `scripts/llap.sh check` or copy a reviewed commit with `scripts/llap.sh update COMMIT`. Serving the site never requires this.
* See the [design notes and research](docs/design.md), [library credits](docs/vendor/credits.txt) and [test photo inventory](tests/fixtures/photos/sources.txt). Each inventory row lists an image ID under https://images.unsplash.com/photo-, its local name and width. These four files are for local upload and storage tests only. They are never shipped to visitors. See the [Unsplash license](https://unsplash.com/license).

## License

Copyright © 2026 David Samson. The original 302.social app, tests and development tools use the [GNU Affero General Public License version 3 only](LICENSE), SPDX `AGPL-3.0-only`. This software comes without warranty to the extent permitted by law. Keep an accessible source offer for the version you serve. If you run a fork, update [Source & licenses](docs/source.html) to point to that version’s corresponding source.

The embedded LLAP modules retain [MPL-2.0](docs/protocol/MPL-2.0.txt). The protocol specification and test vectors are [CC0-1.0](docs/protocol/CC0-1.0.txt). The [comparison dictionaries](docs/words/LICENSE.txt) retain their MIT license. See [third-party credits](docs/vendor/credits.txt) and [test photo sources](tests/fixtures/photos/sources.txt). The app license does not change rights in people’s posts or messages.
