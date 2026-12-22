# Novix on this Mac

[Open Cloud Gaming](http://127.0.0.1:18986/?play=roblox) and select the blue Roblox logo. The local server runs independently of ChatGPT and Terminal. Login starts the server only. A cloud stream starts when someone selects Roblox.

## Manage the preview

The preview uses the macOS login service `local.novix.preview`. Its configuration lives in `~/Library/LaunchAgents/local.novix.preview.plist`. It listens on 127.0.0.1 ports 18986 and 18987. It restarts after an unexpected exit. It does not change the VPN or start a public service.

Double-click **Disable Novix at Login.command** to stop the service and remove its login item. This closes open preview sessions and leaves the project and chat data in place. Double-click **Enable Novix at Login.command** to restore it.

## Editing and data

The source of record is the Novix-Wisp-stage directory. A local installation under `~/Library/Application Support/Novix/LocalPreview/app` lets macOS load the preview without opening the project in Documents. Node 24 or newer is required. The installed server uses the adjacent private `chat` directory. The original snapshot in `work/preview.kaXcm8` remains untouched. Back up the current database and message key together. Keep them out of public packages.

The login service uses an installed copy. After editing the project, run `./local-preview/novix-preview.zsh update` from the project directory when there are no active players. It stages a new build, retains the previous build, keeps the live chat directory, and restarts the server. The commands `status` and `restart` check and restart the installed copy. The comparison preview on port 19376 is for temporary checks only and uses separate data.

## Session limits

An individual Novix browsing route lasts at most 30 minutes. The player releases its session on exit, after 15 minutes without input or after two minutes hidden. Use **Try again** for a fresh session. now.gg may independently queue, end or decline a connection. A network refusal is shown before a game starts. Switching networks is always a manual choice.

## Rollback

The verified source checkpoint is `rollback/roblox-durable.Dw5smS`. Its SHA256SUMS covers the original files. Restore the saved public, engine and trial files to their original paths, then use the update command to serve the old player while keeping current chat data. The Roblox icon is new. For a full return to manual startup, disable the login item first and retain the current chat directory. The saved, original Start-Novix-Preview.command points to the December 17 pre-install snapshot. Keep the updated data path when restoring it to avoid losing newer messages.
