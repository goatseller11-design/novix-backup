# Novix: homepage and browsing proxy

Slim Novix build with the original homepage, wallpaper, browsing UI, and Scramjet/Wisp. The packaged games, game catalog, chat service and private deployment/test files are not part of this build. The full repository snapshot remains in Git history; this update does not rewrite history or change visibility.

## Run locally

Use Node 24+. Install the root dependencies with `npm ci --omit=dev`, then run the same command inside `engine`. From the root, run `npm start` and open http://127.0.0.1:18976. The app listens on loopback only.

## Hosting

This is a Node application, not a GitHub Pages or Cloudflare static upload. On an authorized host, use separate HTTPS shell and isolated content sites (distinct registrable domains), with wildcard HTTPS for the content site, secure WebSockets and private backend ports. See the templates in vps/. Do not bypass the origin and session checks or expose a Mac or open relay.
