# Novix local browser

Open Novix.code-workspace in VS Code. With Node 24 or 26, run npm start and visit http://127.0.0.1:8780/. The browser, website transport and local game listeners bind to loopback. Stop this process with Ctrl+C in the terminal that started it. With the server running, run node --test tests/preview.mjs.

## Design and evidence

reference/ contains the untouched original and the exact work-kit ZIP. The shell keeps the uploaded HTML/CSS, logo, wallpaper, drawer, chrome and tiles. The exact wallpaper is cached locally. The fabricated user count was replaced, simulated chat removed, and unavailable engines disabled. /reference shows the original submitted prototype for comparison.

The real desktop captures evidence/original.jpg and evidence/novix.jpg are both 1280 × 800; original-mobile.jpg and novix-mobile.jpg are 390 × 844. At desktop the search input, first shortcut, Customize and viewport had identical measured boxes; feedback from comparison restored the original 156 px single-tab width at both sizes. Mean absolute JPEG pixel differences across RGB channels were 0.06–0.07 out of 255 on desktop and 0.18–0.21 on mobile. Additional real captures show the library, an upstream page, Chrome Dino and Idle Dice.

## Functionality checklist

| Area | Actual evidence |
|---|---|
| Scramjet navigation | Chromium and native Safari 18.3.1 rendered Example Domain’s body through Novix. Safari followed Learn more across origins to the IANA Example Domains article. Chromium submitted a DuckDuckGo query and displayed actual results. |
| Tabs and navigation | New, close, switch, back, forward and reload exercised in Chromium. Two tabs, selected Studies view, and 35 cards returned after reloading. Tabs and browsing history use sessionStorage. Bookmarks and settings use localStorage on the trusted shell only. |
| Sidebar, settings and shortcuts | Opened Studies, AI, customization, bookmarks and history. Saved a search provider and read it back after reload. A custom shortcut survived reload and opened its real destination; restored default afterward. Movies opens the Internet Archive film collection via Novix. No film streaming test. |
| Studies | 35 recovered enabled entries: 24 GN packages, three other local games and eight publisher URLs. APFS copies keep the local assets independent from Moss. All 27 local entry pages returned HTML. Text filtering worked. Chrome Dino presented its start screen, received Space and created a canvas. Idle Dice displayed its board and points. Library return worked. No claim that every game, fullscreen transition, save or external publisher embed passed. |
| AI | Approved panel retained. Disabled composer and disabled send control observed. No provider requests, credentials or AI endpoints installed. Earlier Moss assistant code supports server-side providers, usage accounting and consent; integration requires a separately reviewed shell-only backend, session authorization, and explicit context-sharing controls. |
| Engine selector | One Scramjet runtime. Both unavailable alternatives were visibly disabled. |
| Security and regression | Four focused tests passed, including separate missing/foreign Origin denials, disabled provider, all 27 local entry documents and byte-exact reference delivery. These tests establish specific controls; they are not a public security certification. |
| Responsive | Desktop and narrow homepage captured; no horizontal document overflow at 390 px. Device keyboards and physical phones untested. |

## Proxy decision

The ZIP inventory was independently matched by SHA-256 for all 27 files, including validation of both WASM binaries and parsing all six maps. evidence/upload-audit.txt lists every file and six duplicate groups. The core reports 2.1.0 build 2b2adc6. Bundled/classic and module builds, controller/core distribution path wrappers and TypeScript injection/SW sources have distinct roles. The TS controller expects RPC, proxy-transports, Scramjet, deepmerge and semver plus build-time version constants. The ZIP does not include a runnable backend or complete worker entry. A complete compiled controller version cannot be inferred just from the source constants.

The uploaded inline regexp modifier fails parsing in this Mac’s system JavaScriptCore. The active previously patched Scramjet 2.0.67-alpha.2 (build c26bfc6) with its matching Moss controller lineage 0.0.14 avoids that syntax, and actually rendered pages on Safari. There is no demonstrated advantage to promoting the newer kit on this machine. The code under runtime/ is a private Novix copy. We did not combine the 2.1 core with the earlier controller.

The bridge registers a service worker scoped to /~/sj/, loads matching rewrite assets and WASM, and streams upstream HTTP through the existing server-side broker. Each top-level allocation has its own temporary loopback content port, upstream origin, capability and expiry. The shell checks sending frame and exact origin. The runtime validates capabilities and allowed destinations, filters headers, pins public DNS resolution and keeps upstream cookies in memory. Loopback WebSocket upgrades reuse the route-scoped implementation; an actual upstream WebSocket session was not exercised. No unrestricted Wisp listener is enabled.

## Limits

This is a local development preview. Different ports provide separate DOM, worker and Web Storage origins but **do not provide distinct native cookie domains**. Shell and content use separate hostnames, and the shell uses no authentication cookies. Avoid signed-in/sensitive browsing until per-site hostname isolation, worker cleanup across port reuse, credential behavior and session continuity are verified. Navigation currently creates a fresh broker scope; logins are not guaranteed to persist. Public AI and public hosting are out of scope.

The previous VPS-only 672-entry library was unavailable. Third-party embeds can prohibit framing, change or disappear. Public website forms, complex media, all game assets at runtime, WebSockets, wide-scale load, and sustained compatibility remain unverified. Dedicated GN game ports are reserved on localhost while the preview runs. Restarting Novix terminates live route grants; reload a page to obtain a new one. The old Mac had under 1 GiB free at the last check; avoid duplicating game trees or making a project archive on this disk.
