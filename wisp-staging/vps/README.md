# Novix • VPS release

This is a source release for one Linux host running Node, systemd and Nginx. It contains the Novix shell, Chat, isolated proxy engine, the packaged Scramjet dependency, 843 catalog entries, covers and the game files they use. The two lockfiles pin the packages to install on Linux. An Internet connection to the npm registry is required during installation.

No production data, cookies, credentials, DNS settings, certificates or Mac dependencies travel with the archive. Starting a new service creates an empty Chat store when Chat is first used. A separate, approved transfer is required to migrate any real accounts. A live database and its matching key must always stay together.

## Before enabling public traffic

* Use a supported Node release compatible with both lockfiles. The Mac tests used Node 26.14.0. Check the Node path in the unit. Use a current Nginx build with SSL, limit_req, limit_conn, map and WebSocket support.
* Provide two separate registrable domains. One hosts the interface, agreement and Chat. The other is dedicated to isolated content. Configure an A record for the shell and wildcard DNS for the content domain. Provide a full certificate chain for the shell and a wildcard chain for the content domain. Keep keys private. Use the same public HTTPS port 443 for both. Configure renewal and verify it separately.
* Use a dedicated edge. Only Nginx should accept public web requests. Keep ports 18976 and 18977 private, block access to internal networks and metadata services, and confine administration to authorized operators. The provided template handles IPv4 HTTPS and assumes no additional proxy or CDN. It is intended for a dedicated virtual host setup with no existing default TLS listener. Check any existing Nginx configuration before enabling it.
* Verify the operator contact, who can use the site in each target jurisdiction, child privacy measures, content and streaming permissions, abuse handling, retention and backup policy. The agreement is an acknowledgement in a browser. It does not verify age, identity or parental consent. Keep paid sponsor placements inactive until approved. The site itself is free.

## Install into a new release directory

Verify the outer SHA-256 checksum against the copy delivered with the archive. Extract into a new empty directory as an unprivileged installer. From the extracted novix directory, run the following checks. These commands do not start a public service.

    sha256sum -c SHA256SUMS
    npm ci --omit=dev --no-audit --no-fund
    (cd engine && npm ci --omit=dev --no-audit --no-fund)
    node vps/check.mjs
    node vps/render.mjs "$SHELL_HOST" "$CONTENT_BASE" "$OUTPUT_DIR"

The first two arguments are lowercase hostnames without schemes, wildcard characters or ports. The third is a new directory outside the application. The renderer rejects shared sites and refuses to overwrite an existing directory. Run it with the real names before installing the generated files. The operator chooses DNS names, network access and certificate paths. Nothing here provisions a server or changes DNS.

## Service layout

| Location | Purpose |
| --- | --- |
| /opt/novix/current | Read-only application release or a symlink to it |
| /etc/novix/novix.env | Generated environment file, root only |
| /etc/novix/tls | shell-chain.pem, shell-key.pem, content-chain.pem and content-key.pem |
| /etc/nginx/conf.d/novix.conf | Generated configuration inside the Nginx http context |
| /etc/systemd/system/novix.service | Unit from the vps folder, running as the unprivileged novix user and group |
| /var/lib/novix-private | Service-owned state directory with mode 0700, outside the web root |

Use a dedicated novix system user and group with no login shell. Keep application code, service configuration and certificates under administrator control. Set service-readable permissions on the release, with no service write access. The unit creates the private state directory. Never serve a project directory as a static web root. The app serves public assets itself.

The generated configuration overwrites X-Real-IP, discards forwarded chains, turns off access logs and supports both Chat and proxy WebSockets. Enable NOVIX_TRUST_EDGE only behind this local edge. Keep request bodies, cookies, upstream URLs, WebSocket headers and route grants out of logs. Check hosting provider logging separately.

## Check and roll back

Validate the generated config with nginx -t and the unit with systemd-analyze verify. After staging behind restricted access, check agreement acceptance, an HTTPS search, video playback, an Arcade game, Chat messaging with separate accounts, sign-out, deletion, session isolation and resource usage. Confirm both certificates and the wildcard routing. Test representative concurrency on the actual host before advertising capacity. Recheck the policy if provider settings change.

Record the existing release target, service and Nginx configuration before switching. Back up the private state directory securely with a consistent SQLite backup and its corresponding message key. Keep these out of the release archive. To roll back, stop the new service, restore the previous release target and matching configuration, check database compatibility and test on restricted access before reopening. Preserve newer user data before any database recovery.

## Public links and policy

Privacy, Terms and Support are available under /?info=privacy, /?info=terms and /?info=support. The public TikTok handle is @novixog. Set the Discord invite and approved contextual sponsor in the links object in public/novix-access.js only when available. The ad accepts a name, a plain-text message and an HTTPS destination. Sponsor links are labeled in Arcade. Never insert unreviewed third-party scripts. Update the revision in server.mjs together with material agreement changes and the effective dates in public/novix-information.html. Rebuild and retest the release after edits.
