# Novix Mac-to-VPS release check

Keep the same Novix source, pinned dependencies, and per-session security rules. The VPS must match or beat the measured Mac baseline, not merely boot. No public promotion is part of testing.

1. Freeze the exact tested source revision, lockfiles, packaged engine assets, and Node major version. Install pinned dependencies on Linux; do not copy macOS binaries or chat data. Start a private Linux preview with TLS, authenticated WebSocket connections, distinct shell/content sites, and loopback-only backends.
2. Use the same client Mac, browser version, connection, and exact test pages. Alternate Mac and VPS arms to reduce variation. Measure cold sessions separately from navigation inside an already-open YouTube tab. Do not count pages loaded before the timer, consent prompts, or a visible player without advancing video.
3. YouTube: use the existing startup check against each private preview. Aim for ten attempts per arm. Each must show a playing frame within 2,000 ms, then show advancing video and decoded audio in the short check. Also verify one minute of continuous playback, seeking, and pause/resume on the VPS. A single fast sample does not pass the gate.
4. Google: time to an interactive search box in ten fresh sessions per arm. Require at most 1,000 ms and a VPS median and tail latency no worse than the Mac results.
5. Upload: use the same authorized synthetic payload sizes and same test receiver, not user files. Compare relay throughput with the median on the Mac and with its direct-network upper bound. The VPS result must match or beat the Mac median; record transferred bytes and failures.
6. Compare playback and browsing medians and tail latency; match or beat the Mac on both. Check the required multi-user workload separately before claiming capacity. Rerun overlapping or noisy measurements rather than passing them. Confirm that authentication, destination restrictions, and route isolation still pass.
7. If any gate fails, keep the public deployment unchanged. Report the failing metric and whether it is an application, connection, or VPS-specific difference. Retain the original build and rollback path.

The local setup is not proof of VPS performance: network paths, shared-host load, and upstream playback behavior can differ. No unprovisioned VPS has been validated.
