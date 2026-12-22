# Novix Mac backup

This private repository contains the December 22, 2026 backup as normal Git files.

- mac-preview: current Mac preview (3,048 files)
- source: original Mac project (3,004 files)
- wisp-staging: staging and deployment files (3,088 files)

Clone or download the main branch to restore the source. The backup includes source, tests, lockfiles, assets, and bundled games. Credentials, chat databases, user uploads, generated dependencies, logs, and unreviewed archives are excluded. The originals were not changed and nothing here is deployed.

Reinstall Node dependencies from the lockfiles. Configure deployment secrets separately. SHA256SUMS.txt records the checksum of the separate local Mac archive, not of GitHub’s Download ZIP.
