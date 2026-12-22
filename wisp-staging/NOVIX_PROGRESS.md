# Novix progress — December 9, 2026

## Follow-up — username suggestions, Novix GC and logo

- Username search shows suggestions as you type. Exact matches appear first, followed by prefixes, substrings and nearby spellings. Discovery privacy, blocks and bans still apply.
- This earlier milestone added Novix GC as a pinned all-account group. The optimization update subsequently retired the room and retained its stored history.
- The chat header uses the supplied red-and-black Novix logo.
- Chromium verified that typing `hihi12` suggests `hihi1234`, typing `hihi1235` surfaces the close match, and hidden accounts stay out of suggestions. Two synthetic users shared the same pinned group and exchanged a live message. The server rejected anonymous access and membership changes. The prior chat regression suite also passed.

Follow-up rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/chat-gc-20261209.k5O5Er
```

## Follow-up — true-black chat theme

The chat shell, conversation panels, composer, sign-in form and settings use pure black surfaces. Controls and bubbles use neutral tones for readability. The wallpaper file and homepage design remain intact.

Theme rollback stylesheet

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/chat-black-20261209.cPwjbI/novix-chat.css
```

## Follow-up — black glass chat

Reintroduced frosted surfaces over the original wallpaper with a black base, neutral highlights, softer panel corners, and a rounded floating composer. Refined dialog and conversation transitions while respecting reduced-motion preferences. The desktop and mobile Chromium regression suite passed.

Theme rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/chat-glass-20261209.3oPCYx
```

## Follow-up — black glass across Novix

Extended the theme to Arcade, the game player, AI Hub, Cloud Gaming, browser menus, settings, and browser chrome while a non-home view is active. External game and provider content keeps its own styling. Chromium verified the homepage styling and geometry against the baseline, all 843 Arcade cards, game launch and return, browser settings, and desktop and mobile provider navigation.

Shell stylesheet rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/shell-glass-20261209.6fliSF
```

## Optimization update — local preview

### Chat

- Incoming messages, edits, deletes and reactions use scoped WebSocket notifications and a small delta request. The client updates affected message elements in place. Typing and read receipts update independently of the message list.
- Preserves loaded pages, scroll anchors, focus and drafts. Recent conversation switches restore the previous history window and reading position. Reconnects retry with backoff and reconcile the loaded history from SQLite. In-app unread badges and a jump-to-new-messages control help while reading older posts.
- The original logo is still available as source artwork. The header now loads an 11,254-byte lossless WebP instead of the 573,167-byte PNG, a 98% reduction. The WebP pixels match the same-size reference raster.
- Chat is private-only. Novix GC was retired from discovery and access. Its stored records remain in SQLite. Existing private chats, account records and messages were preserved. The SQLite comparison found both original preview accounts and zero missing pre-update message rows.

### Arcade and browser surfaces

- Render 48 games at a time. Search and category filters cover all 843 games. A short input debounce avoids redundant DOM rebuilds. Covers still load lazily, and offscreen card rendering is deferred where the browser supports it.
- Loading, retry, empty results and result counts have visible and accessible feedback. Game launch, the AI Hub and Cloud Gaming use destination-specific loading labels and retain the existing isolated proxy paths.
- Chat and non-home surfaces retain their black glass styling. The tested homepage composition, toolbar styles, and geometry matched the baseline. The original wallpaper matched the checkpoint byte for byte. No favorites or recently played feature was added.

### Security review and evaluation

- Reviewed salted scrypt, hashed session tokens, HTTP-only Strict SameSite chat cookies, cookie path scoping, same-origin JSON handling and WebSocket upgrade checks. Added per-email authentication throttling, strict JSON media-type checking and private membership checks on the delta endpoint. Private read/typing notifications are limited to eligible members.
- Browser and API tests verified no chat cookie is visible to page scripts or sent to the shell homepage, and rejected cross-origin API calls, anonymous WebSocket upgrades, outsider deltas and access by removed group members. The proxy smoke test used its separate content origin.
- **Email verification and recovery:** Resend has a no-cost tier with 3,000 emails per month and 100 per day. Sending to users requires a verified domain you control. A setup would use short-lived, single-use tokens stored as hashes, generic recovery responses and session revocation after reset. No sender, DNS or mail service was configured. [Free plan](https://resend.com/pricing) · [Sender-domain requirements](https://resend.com/docs/dashboard/domains/introduction)
- **End-to-end encryption:** Matrix JS SDK with Rust/WASM crypto is the strongest browser prototype candidate reviewed because it supplies a maintained client stack with browser key storage. It would require a Matrix-compatible homeserver, identity and device enrollment, attachment encryption, and tests for device verification, revocation and backup recovery. MLS is a standardized group key protocol with forward secrecy and post-compromise security. It would require more Novix integration for identity, delivery and recovery. Signal's libsignal is unsupported outside Signal and its TypeScript package wraps native components. Novix still uses server-held encryption at rest. [Matrix JS SDK](https://matrix-org.github.io/matrix-js-sdk/) · [MLS RFC](https://www.rfc-editor.org/info/rfc9420/) · [Signal libsignal](https://github.com/signalapp/libsignal)

### Verification and rollback

- Chromium desktop and mobile regression suites passed with four isolated accounts. Tests covered live delta delivery without a thread or snapshot reload, draft and keyboard focus retention, scroll and older DOM retention with more than 100 loaded messages, switching, edited history after server restart, read/unread, private authorization, photographs, block and moderation.
- Arcade tests loaded all 843 cards through pagination, simulated a catalog failure and retried successfully, searched the full catalog, launched OvO and returned. AI and Cloud Gaming loading and retry were tested with simulated capacity errors. Provider sign-in and actual streamed gameplay were outside this run.
- Live Scramjet/Wisp navigation passed. A short YouTube smoke test decoded frames and advanced at least three seconds. Sustained playback and audio were outside this run. No VPS changes or spending.

Optimization rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/optimization-20261209.1J2V0J
```

The private checkpoint contains the changed source files, an online preview database snapshot and its matching message key. SQLite integrity checks passed on the checkpoint and the updated preview database.

## Follow-up — shell and session security

Added a deny-by-default policy to restrict shell scripts, connections and frames. The shipped inline code is allowlisted by hash. Added same-origin resource protection and explicit frame denial. HTTPS mode now issues HSTS and a host-only secure chat cookie. Existing HTTPS chat users would sign in again after adopting the new cookie name. The local loopback preview retains its current cookie.

Chromium blocked an unapproved inline script and passed the chat, Arcade, provider navigation and homepage regression suites. A live Scramjet/Wisp request passed on a separate content origin. An isolated HTTPS-mode backend test verified HSTS and the secure cookie flags.

The preview is loopback-only HTTP. Browser-to-site encryption for network access requires trusted HTTPS termination and certificates. Chat records remain encrypted at rest with a server-held key. End-to-end encryption and VPS changes were outside this update.

Rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/site-security-20261209.mfZDsE
```

## December 11 — frosted glass chat refinement

The Chat sidebar and thread now reveal more of the original wallpaper through smoked translucent panes. A brighter inset rim outlines the panels and anchored composer. Conversation rows distinguish usernames and groups, and accounts with the default avatar display initials. The search and compose controls are easier to spot and use on mobile.

Desktop and mobile Chromium verification covered the new styling, conversation search, incremental message delivery, and composer stability. Screenshots were captured with isolated test accounts. The preview continues to use its existing database.

Rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/chat-glass-20261211.edj0Dx
```

## December 11 — homepage refresh

Introduced a search-first homepage with the original ribbon mark and wallpaper, five labeled shortcuts, and a glass launch panel for Arcade, AI Hub, Cloud Gaming and Chat. Privacy, Terms, Contact and Customize sit in the same responsive footer. The mobile layout stacks the launch panel under search and keeps the toolbar menu reachable.

The homepage styles are scoped to the home view. Existing chat, provider panels and Arcade continue to open through their original handlers. Desktop, portrait mobile, compact mobile and landscape Chromium checks covered the new navigation and controls. The wallpaper matched the saved asset byte for byte.

Rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/home-refresh-20261211.3lPgrU
```

## December 11 — homepage background motion

Added a feathered wallpaper layer that drifts on the left of the homepage and returns smoothly. Chromium verified the left pixels move while the right side and search control remain stationary. The animation is disabled off Home and when reduced motion is enabled. The wallpaper file remains byte-identical.

Rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/home-motion-20261211.sPPTUv
```

## December 11 — water droplets on the homepage leaf

Replaced the wallpaper drift with staggered foreground droplets that fall, flatten at impact, and leave a brief splash and ripple. Landing positions track the leaf image crop in portrait and landscape. The original wallpaper stays still, the effects sit below the controls, and reduced-motion settings disable the animation. Desktop and mobile Chromium verified drop and impact states and that the effect stops outside Home.

Rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/home-leaf-rain-20261211.vHEhjy
```

## December 11 — denser, crop-aware leaf rain

Expanded the rain from four to twelve staggered drops. Desktop and portrait crops each use their own landing points on the leaf; droplet and ripple sizes scale with the viewport. The wallpaper remains unchanged. Chromium verified the effect and its landing points at desktop, mobile, compact mobile, and landscape sizes.

Rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/home-rain-density-20261211.S0EFnb
```

## Local preview

Open [Novix on this Mac](http://127.0.0.1:18986/) and select **Chat** in the Novix sidebar. Port 18987 serves isolated content. This preview uses the same private ingress mode as the normal staging launcher. The existing staging process still listens on port 18976.

The preview uses a separate SQLite copy with the existing account and its original password hash. Old sessions were cleared in that copy. Sign in with the existing credentials or create an account in the preview. Preview changes stay in its database. Automated tests used separate temporary databases and four synthetic accounts.

Preview database directory

```
/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/work/preview.kaXcm8
```

## Implemented

- Replaced the public room with a responsive private chat workspace. It uses the original wallpaper behind translucent panels, with animated conversation switching, round avatars, profile details, a floating composer and a mobile thread view. The main Novix drawer is slightly wider.
- Added friend requests, username discovery, friend removal, conversation filtering, one-to-one conversations, and groups with owner-controlled renames and membership changes. New group members see messages sent after they joined. Existing private history, where present, is imported into restricted one-to-one threads. Historic public-room records stay in the legacy database.
- Added authenticated WebSocket updates for messages, typing, read receipts, unread counts and presence. Mutations use the shell's same-origin API and persist in SQLite. Replies, emoji reactions, edits, deletion and pagination are available.
- Added JPEG, PNG and WebP attachments. The server limits upload bytes and decoded pixels, rejects unsupported formats, re-encodes accepted images to WebP, and checks thread membership before returning an attachment.
- Added display names, bios, preset avatars, discoverability controls, password changes, sign-out and password-confirmed account deletion. Blocking removes the friend relationship and cuts off the direct thread. In shared groups, blocked users' posts are hidden from each other.
- Added message reporting and a local moderation CLI for report review, bans and unbans. A report retains the submitted reason, reported text and a photo indicator. It does not retain a separate copy of the image.

## Security and open work

Messages, photos and report text use authenticated AES-GCM encryption at rest. The server holds the key and can decrypt content. End-to-end encryption remains unimplemented for both one-to-one and group chats.

The chat API requires the shell origin, a custom request header and a valid session for authenticated actions. Chat cookies are HTTP-only and scoped to the chat path. WebSocket upgrades validate the shell host, origin and session. Wisp continues to run on the isolated content origins. Authentication uses salted scrypt. Password changes and bans revoke sessions.

Video attachments, custom profile pictures and banners, email verification, and password recovery remain open. Email delivery was not configured. This is a local milestone. No VPS or deployment changes were made and no paid service was used.

## Verification

| Check | Result |
| --- | --- |
| Account flows | Four isolated accounts. Registration, login, logout, case-insensitive username uniqueness, profile discoverability, password change and account deletion passed. The preview database retained the original account and password hash. |
| Direct and group chats | Friend requests, acceptance, WebSocket delivery, typing, presence, read receipts, unread counts, replies, reactions, editing and deletion passed. Group creation, renaming, adding, removing and leaving passed. |
| Authorization | Denied unauthenticated WebSocket upgrades, cross-origin API calls, outsider reads and writes, unauthorized edits, outside-photo access and access by removed members. A newly added member could not read or react to pre-join posts. A markup payload rendered as text. |
| Photo and storage | A JPEG uploaded and rendered as WebP. An SVG payload was rejected. Messages survived a server restart, reconnect delivered new messages, and the database scan found ciphertext without the tested message text. |
| Moderation | Reporting, local report review, ban, session revocation, unban, block and unblock passed. |
| Browser layout | Chromium desktop at 1440 × 940 and mobile emulation at 390 × 844. Captured screenshots and verified mobile navigation. |
| Proxy and Arcade | Live Chromium request passed through Scramjet and Wisp on a separate content origin. Wisp drain retained the entire 256 KiB fixture. Shell ownership and browsing-policy checks passed. All 843 catalog entries loaded and the OvO HTML returned 200 on its game origin. |
| YouTube | Short browser smoke test decoded video frames and playback advanced by at least three seconds. Sustained playback, audio and media controls were outside this run. |
| Other integrations | Confirmed the Cloud Gaming and AI entry points in the shell. Provider sign-in and streamed gameplay were outside this run. Wallpaper matched the checkpoint byte for byte. |

The source test harness and local logs are in the current Codex chat's `work/` directory. The screenshots use synthetic test accounts.

## Rollback checkpoint

```
/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/chat-private-20261209.OJzRXp
```

The checkpoint includes the original chat service, shell server, HTML, chat client, dependency manifests, wallpaper, SQLite online backup and corresponding message key. SQLite returned `ok` on the checkpoint integrity check. The directory is private because it contains account hashes and the database key.

Restore the checkpoint source files to their original locations with the relevant server stopped. The current preview writes to its own database. If rolling back a migrated database, preserve the current database first, then restore the checkpoint database and matching key together. Earlier backups were preserved.

## Local moderation

From the staging project directory, set `NOVIX_CHAT_DATA_DIR` to the desired initialized chat database directory, then run one of these commands.

```sh
node chat-moderation.mjs reports
node chat-moderation.mjs show REPORT_ROWID
node chat-moderation.mjs ban USERNAME
node chat-moderation.mjs unban USERNAME
```

## December 12, 2026 · Proxy bootstrap and 20-user Mac staging

The updated local preview is running at http://127.0.0.1:18986/ against the previous preview database. The original homepage and wallpaper are unchanged. All 843 distinct catalog entries remain available. No purchases, migrations or VPS deployment changes were made.

- A dedicated static origin now serves the versioned libcurl browser module. Repeated routes transfer 243,933 rather than 1,081,996 bytes across the six engine packages. Cold engine bytes fell to 960,325. Precompressed Brotli representations are validated against the installed source at startup.
- The instrumented shared content listener rejected 292 connections at its old limit of 64. Its loopback ingress budget is now 160, with owner/stream limits preserved. The isolated replay peaked at 119 connections with zero drops. All 120 cold/repeat bootstrap journeys in the 20-client waves completed.
- A one-minute 20-user mixed run on the Mac completed 48 browsing actions, 176 authenticated chat sends, 352 socket delta events, and 120 Arcade checks. The single YouTube viewer advanced 13.6 seconds. A faster burst missed one browsing action and could not verify playback. These runs do not certify 20 simultaneous streams or the VPS.
- The Wisp URL contains no route secret. The handshake verifies a separately offered grant and selects only the public subprotocol. Wrong origin, missing grant, invalid grant, released grant and authorized reconnects were checked. The TLS loopback fixture verified authenticated WSS with a trusted test certificate and the Secure shell cookie. The promoted preview passed a real Chromium navigation through Scramjet/Wisp.
- The isolated chat, permissions, persistence and ciphertext-at-rest suite passed. Short YouTube playback, audio decoding, pause, seek and resume passed. A separate 30-second sample tracked direct playback closely and decoded 939 frames. Sustained playback remained inconsistent in the one-minute tests, which included player resets. Signed-in cloud gameplay and 20-user VPS capacity are unverified.
- The original Switched.cloud deployment and separate existing trial were confirmed. The bounded VPS measurements used the existing build. OVH provisioning was not confirmed.

[Full performance report, website matrix and limitations](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Proxy-Performance.md) · [Private rollback checkpoint](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/work/perf-dec12/checkpoint) · [Benchmark records](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/work/perf-dec12)

## 2026-12-13 — Cloud Gaming restored
Removed the Roblox and CloudMoon trials, player, local helper and streaming endpoints. Xbox Cloud Gaming and GeForce NOW remain. Previous experiment files are retained only for rollback. The preview runs server.mjs directly.

## Dec 13 — Roblox compatibility investigation
Removed the old nowgg.fun launcher from the main preview (18986). Backup rollback/roblox-proxy-retired.l9FlT3. The updated player stays in trial/roblox-player (preview.sh, 19276). It distinguishes live MediaStream frames from loading videos, retains interactive provider steps, handles errors, and adds a 15-minute idle timeout. No VPS changes.
Chromium 390/1024/1440 tests covered fullscreen, retry, exit, six unique Novix routes and release requests. Three browser sessions rejected each other's renewals (403), accepted their own (204), and rejected released routes (410). A canvas MediaStream fixture exercised the live-frame transition and volume change to 28%. This was not gameplay. Testing scripts and screenshots are in the Dec 9 workspace under work/now-qa.
Direct Chromium reached provider loading video but also returned a provider error. The Novix proxy still received TLS code 35 from 24.ip.nowgg.fun. Provider authorization, authentication, stream allocation, per-user Roblox progress, gameplay and service-side teardown remain unverified. Keep out of the live build until resolved.

## Dec 13 — Luna connection recovery, trial only
Checkpoint `rollback/luna-tls.52VsCA/`. Trial `http://127.0.0.1:19276/?play=luna`. Main preview 18986 still responds with HTTP 200. No VPS or account changes.
The trial catches libcurl error 35 and offers retry/back. Only the exact Luna Roblox URL also offers explicit direct HTTPS in a sandboxed credentialless frame. This exposes the browser IP to Luna and is a separate fallback outside the proxy. Do not use real credentials. No TLS checks disabled.
Playwright Chromium on 19276 verified no direct request before consent, TLS 1.3 HTTP 200, catalog, Roblox guest prompt, fullscreen, exit and proxy retry. One catalog load timed out before a successful retry. HTTP 401 responses observed. Accepting the guest notice returned to the catalog without video. Proxied TLS, gameplay and provider account isolation remain unresolved. Do not promote to main.

## Dec 13 — nowgg.fun trial on 19376
Rollback checkpoint `rollback/nowplay.XZVM7m`. Portable Node preview and environment details in trial/roblox-player/README.md. Mac trial http://127.0.0.1:19376/?play=roblox replaces Luna with the nowgg.fun launch path, floating controls and explicit WebRTC failure handling. Main installation unchanged. No spend or VPS changes.
Verified on Mac with 390 and 1440 px Chromium, four distinct launch/retry routes, fullscreen, exit and release. Synthetic stream verified decoded frame handoff and 28% volume. Three independent browser owners and 52 simultaneous local route leases passed cross-owner denial, renewal and release. Hosted shell and isolated content routing tested over loopback with public-style Host headers. No Linux deployment or TLS termination tested.
Both direct Chromium and proxied runs reached nowgg.fun but it reported WebRTC unavailable. No Roblox video, authentication, provider session isolation or remote teardown verified. The backend manages proxy routes, not remote browser instances. No claim of 50 live players. Test scripts and screenshots in the Dec 9 workspace under work/now-live.

## Dec 13 — WebRTC diagnosis and bounded retry
Checkpoint rollback/rtc.PI1xIl. Updated trial at 19376 only. The player checks the same STUN service as nowgg.fun without recording addresses, retries a failed provider check once, and detects visible prompts before slow assets finish loading. Mac Chromium gathered a server-reflexive IPv4 candidate in 206 ms. The provider's short check still intermittently fails. On successful checks the next host 24.ip.nowgg.fun failed TLS directly in Chromium (ERR_SSL_PROTOCOL_ERROR) and through Novix (libcurl 35). No TLS settings changed. No game frames or authentication verified.

## Dec 13, 2026 — Roblox display PASS in the main local preview

**PASS for display only.** The agreed check ends when the real Roblox welcome screen is visible inside Novix. No Roblox account was used. Signed-in gameplay and concurrent live players were outside this check.

[Open Cloud Gaming](http://127.0.0.1:18986/?play=roblox) and choose **Play Roblox**. The Mac preview now uses the public Brookhaven RP page on now.gg. The old nowgg.fun connection is only available for comparison on 19376. Its intermittent WebRTC and TLS failures remain unresolved. The working route preserves provider controls, ads, prompts and queues. No certificate checks were disabled.

- Two independent Mac Chromium launches on the main preview displayed the streamed Roblox Create Account and Sign In buttons. Video measured 1280 × 720, with frame counts increasing from 13 to 283 and 5 to 322. Exit released each Novix route with HTTP 204. A browser error with no name was recorded during the first load without interrupting the display. It did not recur on the second launch.
- Earlier trial checks displayed the same screen in a 393 × 852 mobile Chromium viewport on the Mac. The provider can rotate its video for landscape. The comparison trial also showed the empty sign-in form in response to a tap. No password, login code or user account was used.
- The player reports real provider and video states, offers volume, reconnect, fullscreen where supported, and exit. Trial checks covered provider overload, origin restrictions, no automatic consent, and cleanup. The browser route is owner-bound and separate from chat. The earlier 52 simultaneous Novix route leases measured local routing capacity only. The provider controls stream availability and remote account lifecycle. Remote session isolation, logout and saved progress remain unverified.
- The homepage stylesheet, original wallpaper and catalog matched their pre-change hashes. Both previews returned 843 games. No VPS changes, paid services or chat database migration. Linux hosting remains unverified.

[Mac display](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Roblox/mac-welcome.png) · [Menu](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Roblox/cloud-menu.png) · [Loading](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Roblox/loading.png) · [Mobile viewport, trial](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Roblox/mobile-display.png)

Main rollback is in `rollback/roblox-display.SP0HLq/` with checksums for the four original application files and progress log. Restore only the saved application files in public/ and engine/ and restart the local preview to revert the integration. Earlier trial rollback is in `rollback/roblox-stream.GBALw1/`. Keep the backups and chat data separate.

## December 13, 2026 — Roblox game-only view

**Display PASS.** Cloud Gaming → Play Roblox opens the native live stream in a full-window player. The surrounding now.gg header, search, recommendations, ad columns, bottom banner and provider toolbar are outside the game view. Novix leaves the provider's launch sequence intact, showing its own loading status while the player starts. Only the dedicated Roblox route uses this layout. The normal browser, other cloud providers and homepage keep their previous layout.

Move to the top edge near the center, or tap the top center on a touchscreen, for Exit, Volume, Reconnect and Fullscreen. The controls hide again after inactivity. On a phone, turn the device sideways. The layout preserves the full game image without stretching. A wider or taller window can show margins around the stream.

- Live display checked on the Mac in the ChatGPT browser and Chromium. At 1280 × 720 the stream covered the viewport. The 1334 × 868 window, a 930 × 786 window and a 1440 × 900 window retained the complete 16:9 image. Emulated phone checks covered 393 × 852, 852 × 393 and a turn back to portrait. The mobile video measured 1280 × 640. The feed received the center hit test, and both desktop and mobile closed their Novix routes with HTTP 204.
- Checked the original reward reminder on the earlier build. Reproduced its labels and nested backdrop in a local browser fixture. The game stayed visible and neither reward choice was clicked. Chromium and WebKit fixture checks also covered removal of background links, startup, interrupted playback, resuming, capacity, origin restrictions, consent and cleanup. Each released all six routes. Chromium also checked volume and both fullscreen modes.
- Scope is visual. Provider traffic and startup time remain. This cannot filter anything drawn inside the actual game stream. A required provider interaction may still appear. No login, signed-in gameplay, reward transaction or VPS deployment was performed. The provider controls availability and may change its layout.
- Pre-change files and checksums are in `rollback/roblox-viewport.I47bHY/`. To revert, restore its three public files and engine/session-client.js to the same project paths and restart the local preview. The wallpaper, homepage styling, chat assets, catalog and server code match their pre-change hashes. The catalog contains 843 entries. No spend.

[Open Cloud Gaming](http://127.0.0.1:18986/?play=roblox) · [Desktop screenshot](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Game-View/Roblox.png) · [Mobile screenshot](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Game-View/Mobile-landscape.png) · [Checks](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Game-View/checks)

**Main preview confirmed — PASS.** The updated player went live locally on port 18986. Desktop and emulated phone launches both moved from loading to live video with zero sampled exposures of the surrounding page. Both sessions released on exit. Repeat local checks in Chromium and WebKit released all 12 test routes. The user also confirmed that Roblox worked and passed. Automated verification stopped at the welcome screen.

[Fullscreen capture](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Game-View/Fullscreen.png) · [Controls](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Game-View/Novix-controls.png)

## December 17, 2026 — Roblox on the Mac

**Live display passed.** The main [Cloud Gaming preview](http://127.0.0.1:18986/?play=roblox) reached the Roblox welcome and sign-in screen through now.gg in two isolated Chromium sessions on the Mac. The owner had turned off the VPN. No network settings, credentials, purchases or VPS deployments were involved. No Roblox account was used. Signed-in play, a physical phone and simultaneous cloud game capacity were outside this check.

- The Roblox row uses the 256 px icon from the installed Mac application. The icon, text and Play button all launch the game. The comparison preview now uses the current launcher by default. The older comparison remains available explicitly.
- An expired shell is renewed once without reloading the tab. A rejected destination stays rejected. Temporary heartbeat failures are tolerated and closed sessions still release their routes. A pending prompt no longer consumes the Play attempt. A paused stream keeps its recovery deadline.
- The network error now identifies the specific now.gg refusal observed on December 14. Novix retains the original response for the player and reports only a status to the shell. Future access depends on the provider and the connection.
- The private login service starts the local preview after login and restarts it on abnormal exit. The main server was stopped before this repair. An interruption test demonstrated automatic restart, then the original open tab renewed its expired cookie and launched successfully. Disabling, enabling, and rechecking the service also passed. No whole-Mac reboot was performed.
- Because the login process could not open the startup script in Documents, the running copy and a verified SQLite snapshot with the original key live under `~/Library/Application Support/Novix/LocalPreview`. The original files are intact. Both manual and managed startup now select the current data. The database integrity check, schema and content comparison and key comparison passed. New edits to the source need the [local update command](local-preview/README.md).
- On the live desktop check, decoded frames increased from 290 to 316 at 1280 × 720. The touch viewport grew from 148 to 308 frames at 1280 × 640. The sampled views showed no surrounding provider catalog. Both sessions released on exit. Fullscreen, resizing, touch rotation and the menu at four viewport sizes passed.
- Chromium and WebKit also passed local simulations for expired sessions, retry, heartbeat loss, delayed Play, paused video, errors and cleanup. Each browser released all six test routes. The three existing policy tests passed. The catalog returned 843 games. Wallpaper, home stylesheet, catalog, Chat scripts and styles, server, adapter and Wisp matched the original hashes.
- The persistent part is the local launcher. Novix still expires individual routes at 30 minutes and releases idle or hidden sessions. Provider availability and session duration can change.

[Mac startup and rollback](local-preview/README.md) · [Checkpoint](rollback/roblox-durable.Dw5smS/) · [Cloud Gaming](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Roblox-Repair/Menu-desktop.png) · [Desktop](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Roblox-Repair/Desktop-wide.png) · [Mobile](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Roblox-Repair/Mobile-landscape.png) · [Verification](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Roblox-Repair/checks/)

## December 17, 2026 — Roblox promotions and Leave Game

Both changes are live in the [local Cloud Gaming preview](http://127.0.0.1:18986/?play=roblox). The local login service uses the updated build.

- The Roblox card, loader, controls and error messages use neutral copy. The game view hides the provider catalog and optional promotion panels, including reward reminders, premium offers, app promotions and upgrade buttons. It leaves sign-in, verification, consent and payment prompts intact. Novix does not click offers, skip the launch timer or edit the video stream. Promotions drawn inside the stream and new provider layouts may still appear.
- **Leave Game** stays in the upper right while the toolbar is hidden, during connection and retries, and in fullscreen. It closes the game frame, stops local timers, releases the Novix session, returns to Cloud Gaming and restores keyboard focus to Play Roblox. A delayed connection that arrives after leaving is released without reopening the game. This closes the Novix session. It does not log the user out of a Roblox account.
- The existing source checkpoint for this change is [roblox-leave.9JBVv5](/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/roblox-leave.9JBVv5/). Its hashes passed. The [previous installed application](/Users/haythammutan/Library/Application%20Support/Novix/LocalPreview/previous.COrZrC/app/) also matches those four source files. To revert the UI, restore the four files in the checkpoint's public and engine folders to the same project paths, then run the local preview update when idle. Leave the chat data directory in place.

### Verification on the installed Mac preview

| Check | Result |
| --- | --- |
| Live welcome screen | Desktop Chromium at 1280 × 720 rose from 301 to 399 decoded frames. Mobile Chromium emulation at 1280 × 640 rose from 305 to 411. The game remained visible across resizing and phone rotation. Neither run showed the surrounding provider page or a promotional control in sampled views. Each received one session and released it once. |
| Exit controls | Tested 14 window widths from 320 to 1280 pixels in Chromium and WebKit with local test frames. Touch, keyboard, hidden controls, errors and late responses passed. Chromium also passed exit from Novix fullscreen and the inner frame's fullscreen mode. |
| Independent sessions | Three concurrent test frames in two profiles started with active sessions. After each exit the server reported the closed session gone (410) and remaining ones active (204). |
| Delayed overlays and recovery | Simulated reward reminders, image buttons and changing promotional text were hidden without clicks. Required prompts, including a form replacing a promotion, remained available. Both browsers passed reconnect, expired session, retry, permission and cleanup checks. |
| Regressions | All three policy tests passed. The catalog still contains 843 games. The homepage stylesheet, wallpaper, chat assets, Roblox logo, server, adapter and Wisp files matched the checkpoint. The Mac's network settings and VPS were untouched. Cost was $0. |

Live testing stopped at the Roblox welcome screen, as requested. Signed-in gameplay was outside this check. The mobile test used an emulated phone on the Mac. Roblox uses landscape orientation on phones.

[Game view](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Leave-Game/Desktop-wide.png) · [Controls](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Leave-Game/Desktop-controls.png) · [Phone](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Leave-Game/Mobile-landscape.png) · [Cloud Gaming](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Leave-Game/Desktop-cloud.png) · [Checks and logs](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Leave-Game/checks/)

## 2026-12-19 · Proxy transfers and proposed ad placements

Updated the project and local preview at http://127.0.0.1:18986/. No VPS changes, spending, live advertising, production account edits or forced playback. The wallpaper and 843-game catalog are unchanged.

- The relay now reads into Wisp frames, reduces upload copies, waits for socket backpressure and limits outstanding upload credits. The browser overlaps startup with a granted destination connection, reuses rewriter bytes, and checks for visible content sooner. Chat photos use multipart uploads to avoid base64 overhead with legacy JSON support and the same server-side validation.
- In Chromium, 4 rounds across Example, the Wikipedia Internet article, Cloudflare's test site and IETF gave 16 successful openings per version. Median time until content painted and the Novix cover cleared fell from 685 to 442 ms (35.6%). Per-site medians improved by 32%, 18%, 72% and 19% respectively. Network variance was high, especially Cloudflare. IETF produced page-script errors on both versions. Earlier development builds varied. This sample cannot guarantee a speedup for every site.
- The controlled relay test alternated 11 measured 48 MiB transfers per direction and version, 16 KiB upload chunks, one excluded warmup, comparing every byte in order. Median download rose from 762.32 to 1134.31 MiB/s (+48.8%) and upload from 513.03 to 698.17 MiB/s (+36.1%). These measure local relay capacity with an isolated TCP fixture, not ISP speeds. Four live 1 MiB Cloudflare tests per version showed download 13.60 → 15.65 Mbps and upload 7.45 → 7.78 Mbps.
- Three relay policy tests, three verified HTTPS tunnels through the updated preview, invalid and revoked grant tests and the four-account Chat suite passed. The Chat checks included desktop and mobile, photo rendering, access denial and invalid files. YouTube decoded video and audio for about 40 seconds, then the tracked player reset. A separate pause, seek and resume check passed. Uninterrupted playback beyond that point remains unverified.
- Six screenshot concepts cover the homepage, above the Arcade player, before Roblox, below its player, the AI Hub and the Arcade catalog. The Roblox player uses an earlier saved welcome-screen capture. Confirm provider and network permission before monetizing those surfaces.

Rollback checkpoint — /Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/proxy-transfer.30kZO1
Screenshots and measurements — /Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Speed.RZPLXn

## December 19, 2026 — First visit, public policies and VPS handoff

Updated the Mac project and local preview at http://127.0.0.1:18986/. No VPS changes, public deployment, paid placement or spending. The existing catalog and wallpaper match the rollback copy. The installed Chat database stayed outside the release and all test accounts used a separate store.

- The first visit shows the original wallpaper and a black glass agreement with access to Privacy, Terms and Support. The server waits for acceptance before sending the application or granting new Chat or browsing access. Decline sets no agreement. The saved revision cookie is the same across browsers and lasts up to 400 days. Clearing the cookie or changing the revision brings the agreement back.
- The footer links to /?info=privacy, /?info=terms and /?info=support. Only Chat needs a Novix account. The policies cover the proxy, session storage, external sites, ads, Chat, deletion, abuse handling and permission for users under 18. The server holds the key for stored Chat messages and photos. No end-to-end encryption claim.
- TikTok opened the public @novixog profile with no referrer or opener. Discord shows Coming soon until an official invite exists. Novix is free. The Arcade sponsor slot remains inactive until a name, HTTPS URL and approved copy are supplied. Both configurations are in public/novix-access.js. A local fixture verified the label, text-only rendering, invalid destination rejection and no automatic sponsor network requests.
- Loaded Inter from the Novix origin with its license. Removed third-party font access from the shell policy. Limited public files and relay message size, suppressed relay destination logs, tightened cross-site separation and made the HTTPS edge overwrite forwarded IP addresses for login limits.
- Chromium passed agreement, decline, recovery, keyboard, repeated visit, policy, support and deep link tests at 1366 × 850, 390 × 844, 320 × 568 and 812 × 375. The welcome screen and homepage made no external requests in fresh profiles. All 843 Arcade entry pages and 843 covers responded. Search, lazy rendering, retry, OvO launch and return passed. Four temporary accounts passed private and group chat, photos, abuse handling, access denial, deletion and restart checks.
- The live Roblox welcome stream and Leave Game passed. Xbox, GeForce NOW and Gemini loaded their public interfaces. No signed-in gameplay was attempted. ChatGPT and Claude stopped at verification and DeepSeek returned an error. A separate test against the rollback build produced the same three outcomes.
- The extracted release passed 18 of 18 page checks. Median visible times across three runs each were Google 0.42 s, YouTube 0.76 s, Facebook 1.29 s and Wikipedia 0.68 s. Three 1 MiB samples per direction gave 30.63 Mbps down and 8.13 Mbps up. YouTube started in 3.34 s, decoded audio and video, paused, sought and resumed. The installed service then opened Google, YouTube and Facebook again. These measurements apply only to this connection and test browser.
- The HTTPS test used local Nginx 1.30.9, a temporary certificate, separate test domains and secure WebSockets. Google loaded with no Novix cookies on its content origin. Denied cross-owner operations across 20 simultaneous proxy grants. This was an isolation test, separate from capacity testing. Login throttling, session restrictions, private IP checks and the two production dependency audits passed. No known advisories were reported at test time.
- Archive verification matched 2,933 files in a fresh extraction and the staged project. Clean installs and preflight passed on macOS. The Linux x64 dependency resolution check used scripts disabled. The actual Linux service and VPS performance remain untested. See vps/README.md for the HTTPS host, separate wildcard content site, certificate, state and service requirements.

Before public release, check applicable youth privacy and operator contact requirements, permissions for game distribution and the scope of any commercial now.gg authorization. The browser agreement cannot verify parental consent. The package includes no private data or keys. A transfer of live Chat data would need to be handled separately.

Release — /Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Launch.Uj6Aqy/Novix-VPS.tar.gz
SHA-256 — 17fc371fcdf6f040f14e5b4c774f12dc9517398bac2ca03ca0a6394a7c56400d
Launch report and 19 screenshots — /Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Launch.Uj6Aqy/Launch-report.html
Rollback — /Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/launch-agreement.V9N21Q
File lists — /Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Launch.Uj6Aqy/checks/replaced.txt and /Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Launch.Uj6Aqy/checks/added.txt

## 2026-12-20 · YouTube startup refresh fixed

The user confirmed that the unwanted refresh is gone. The Mac preview is running at http://127.0.0.1:18986/. No VPS changes, user account changes or spending.

- The recording showed YouTube returning to placeholders after the first page had appeared. In a visible Chromium window, a dark-mode launch made two document requests 1.789 seconds apart. The second added themeRefresh=1. Headless Chromium alone did not reproduce the symptom.
- In engine/session-client.js, Novix now requests YouTube’s dark theme at startup on dark devices. The change is limited to the existing YouTube page list and respects explicit theme and themeRefresh links. Exact matches for generated defaults map back to the submitted address, avoiding an extra Back entry. Real redirects stay visible. The homepage, wallpaper and catalog matched the checkpoint.
- Staged Chromium in dark and light modes and WebKit in dark mode each made one initial document request, retained search input and focus, and loaded once per Reload and Forward. Back returned home in one click. The user confirmed the fix on the preview. The additional installed run of engine/tests/youtube-refresh.mjs passed the dark startup and typing checks, then timed out waiting for the manual Reload step.
- WebKit and headless Chromium passed short playback, pause, seek and resume. Visible Chrome on local HTTPS decoded 240 frames in 7.9 seconds of media time. Visible Chrome playback on loopback HTTP also crashed the embedded frame on both old and updated builds. This separate issue remains open.
- Verified the 843 game pages and covers, Arcade launch and retry, AI and Cloud panels, navigation, route separation, relay policy, and a fresh package install and local HTTPS and WSS checks. All 2,933 files passed the extracted archive checksum check. No public deployment.

[Report and four browser screenshots](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Refresh.EPv3aY/Novix-Refresh-Report.html)  
[Updated local VPS archive](/Users/haythammutan/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/outputs/Novix-Refresh.EPv3aY/Novix-VPS.tar.gz)  
SHA-256 `b21ebc8c4690a9129b8105a9c4e1d09df6a358dbdcaa6257ceb513cacd2de1d4`  
[Verified rollback checkpoint](/Users/haythammutan/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage/rollback/refresh.ZHzKZM)

To restore this change, replace engine/session-client.js from the checkpoint, remove only the new optional engine/tests/youtube-refresh.mjs, then run `./local-preview/novix-preview.zsh update` from the project. The Chat data is separate.
