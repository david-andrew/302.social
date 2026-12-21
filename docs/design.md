# Designing for the moment after hello

The question behind [Internet Friends](https://xkcd.com/3338/) is how to find people worth talking to when strangers can arrive at machine scale. In this experiment, start with someone you have met, then let their connections open doors to conversations. People who haven't met yet can still become friends. Only direct links require meeting.

## Product choices worth testing

| What we want | What the app does | What to check with users |
| --- | --- | --- |
| A useful five-minute visit | Six chronological posts per page, deliberate older-page control and a visible end. No autoplay, streaks or engagement ranking. | Can people find what changed and confidently stop? |
| Time for actual conversation | Direct messages, rated nested replies, collapse controls and a newest-first alternative. | Do people receive thoughtful replies? Do unpopular but useful contributions remain findable? |
| Practical local knowledge | Search by topic, text, person and user-supplied place. No automatic location tracking. | Can people find an old tip? Are they surprised by the public audience? |
| Meaningful connections | Milestones for meeting, an alternate path and checking in again. No public leaderboard, prizes or deadline. | Do users feel pressure to sign for strangers? |
| Recoverable trust | Inspect the route, check in after 90 days, review public allegations, withdraw a report, unlink a lost account or block messages. | Can someone explain the difference between unlinking, blocking and reporting? |

A [panel study by Burke and Kraut](https://onlinelibrary.wiley.com/doi/10.1111/jcc4.12162/abstract) associated personal messages from close contacts with better self-reported well-being. The study was observational, and it does not establish that this particular product will improve well-being. The [National Academies' review of social design](https://www.nationalacademies.org/read/27396/chapter/7) discusses persuasive features and harassment risks, particularly for adolescents. Six posts and a 90-day check-in are product hypotheses. There is no evidence here that those exact numbers are optimal.

## Trust decisions

A relay can drop updates. A trusted introducer might be fooled. An entire group could collude. A name and photo can be copied. A signature can show control of a key while saying nothing about how many people use it. Read [the original Sybil attack paper](https://www.microsoft.com/en-us/research/publication/the-sybil-attack/).

Imagine Alex knows Bo, and Bo is the only route to Chris. A report on Chris by someone reachable only through Chris receives zero weight. A hundred reporters all reached through Bo cannot contribute more than the strongest one on that branch. A separate report by Alex's other direct contact can add weight. Distinct first links can still hide a common source. Counts are clues for a conversation. They never trigger an automatic punishment.

If removing one intermediary would disconnect an entire flagged group, the app calls attention to that route. An isolated community may have a single legitimate bridge. Punishing the bridge automatically would discourage people from welcoming newcomers and give organized false reports too much power.

The optional review pause uses a second measure. It counts [vertex-disjoint paths](https://networkx.org/documentation/stable/reference/algorithms/generated/networkx.algorithms.connectivity.disjoint_paths.node_disjoint_paths.html) to other people reporting the same behavior. It excludes the subject. A pair of paths that start with different neighbors but must pass through the same person count only once. One person can still operate several accounts and coordinated reports can still be false. The default leaves the feed unchanged. Test whether users can explain the difference between a path, a source and the truth of a claim.

## Privacy, recovery and deployment

Public dissemination helps independent verification and also makes association maps easy to collect. Unlinking does not erase them. Public allegations carry retaliation risk. Before a public pilot, investigate scoped audiences, private reporting, appeal and review procedures, key rotation, independent security review and sustainable moderation. The prototype replays the full log. It has no large-network storage, anti-flood guarantees or automatic reconciliation of diverging replicas.

[WebAuthn](https://www.w3.org/TR/webauthn/) lets an authenticator check its user locally. [Apple describes device-local biometric templates](https://support.apple.com/guide/security/biometric-security-sec067eb0c9e/web) and [passkey synchronization](https://support.apple.com/en-us/109016) separately. A new device can unlock a synced credential using its own enrollment. Raw face, voice and typing samples would add sensitive records, noisy matching and barriers for people unable to provide them. The app never collects them. [NIST's authentication guidance](https://pages.nist.gov/800-63-4/sp800-63b.html) discusses fallback methods and the limitations of biometrics. The local passphrase fallback follows [OWASP's PBKDF2 work-factor guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). A stolen backup can be guessed offline, so choose a long, unique passphrase.

The pilot has no threshold recovery by friends. Giving one neighbor unilateral reset authority could let them take over an account. The fallback is to revoke links to the lost key and meet again. An SMS bridge would still need the same signed records and current reachability checks. No SMS or paid messaging service is connected.
