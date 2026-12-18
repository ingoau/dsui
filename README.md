# DSUI

DSUI is a responsive, keyboard-driven console for a Synology NAS. It uses DSM accounts and one configured NAS. The demo runs against sample data in the browser.

[Dark overview](docs/screenshots/dark.png) · [Light overview](docs/screenshots/overview.png) · [Phone](docs/screenshots/mobile.png) · [Navigation](docs/screenshots/mobile-nav.png) · [Command palette](docs/screenshots/command-palette.png) · [Control Panel](docs/screenshots/control-panel.png)

## Run with Docker Compose

For a fresh checkout, create a local `.env`. Give each checkout a distinct Compose project name. Leave `APP_PORT` unset for a free loopback port. Omit `DSM_URL` for demo-only mode.

```dotenv
COMPOSE_PROJECT_NAME=dsui-my-worktree
DSM_URL=https://diskstation.example.org:5001
```

For a NAS with a private certificate, put the verified PEM certificate or CA in `dsm.crt` and add these settings to `.env`. Use the DNS name in your certificate for `DSM_TLS_NAME`. The NAS URL can then use a LAN IP. Replace a pinned leaf certificate when DSM renews it and recreate the container.

```dotenv
COMPOSE_FILE=compose.yaml:compose.tls.yaml
DSM_TLS_NAME=synology
```

```sh
docker compose up --build -d
docker compose port harbor 8080
```

The Compose service name remains `harbor` for existing installations. Open the reported loopback address on the Docker host and sign in with your DSM account and two-factor code if enabled. **Explore demo** also works when a NAS is configured. Stop with `docker compose down`. There is no database or persistent application volume.

For other devices, put an HTTPS reverse proxy in front of the loopback port and set `PUBLIC_ORIGIN` to the exact external origin, for example `https://dsui.example.org`. Preserve the Host header. Configure your proxy's body limits and timeouts for large transfers. HTTP to DSM requires `ALLOW_HTTP_DSM=true` and exposes credentials over that connection.

Keep NAS passwords out of project files. DSUI keeps DSM session IDs in server memory. The browser receives an opaque, HTTP-only, SameSite Strict cookie. Sessions expire after 30 minutes of inactivity. Signing out ends the local session and requests a DSM logout.

## Navigation

- **⌘ K** or **Ctrl K** opens search. Find a view, app, setting, folder or action. Use the arrow keys and **Enter** or press **Shift Enter** to search the NAS for files. **/** opens search and **?** shows shortcuts.
- Press **G**, then **O**, **F**, **S**, **R**, **A**, **U**, **N** or **C** to open overview, files, storage, resources, activity, users, network or Control Panel. **[** toggles navigation.
- **Customize sidebar** adds sections, pins folders and apps, hides items and changes their order. Control Panel replaces the main navigation with settings. Files has a folder tree. Phones use a navigation drawer.
- **Customize** reorders and hides overview widgets. Preferences include theme, accent, density and polling interval. List controls change sorting and visible columns. Preferences and pins stay in this browser for the NAS and account.

## Coverage

Controls depend on the account's permissions, the model and the APIs exposed by DSM and installed packages. DSUI checks the current state before sensitive changes. DSM can still reject a request. After an interrupted write, check the result directly in DSM before retrying.

| Area | In DSUI | Use DSM for |
| --- | --- | --- |
| [Files](docs/screenshots/files.png) | Folder tree, multi-select, create, rename, bulk copy and move, delete, conflict handling, recycle-bin recovery, search across shares, streaming transfers with progress, sharing links and file requests | Archive tools, unsupported guest downloads and guest upload forms |
| [Storage](docs/screenshots/storage.png) | Pools, volumes and drives, quick and extended S.M.A.R.T. tests, run or toggle existing tests, scrub controls, eligible single-drive replacement and degraded pool repair with typed confirmation | New pools, multi-drive changes, unsupported RAID layouts and new test schedules |
| [Access](docs/screenshots/admin.png) | Local users and groups, passwords, membership, shared folders, permissions, share-root Windows ACLs, NFS rules and quotas | Domain administration, recursive ACL changes and unsupported custom rules |
| [Control Panel](docs/screenshots/control-panel.png) | Searchable settings, secondary interfaces, MTU, VLAN and bond controls, firewall rule editing, default certificate selection, reverse proxies, notifications and power schedules | Management interface changes, certificate import and issuance, new notification provider setup, firmware upgrades and advanced wizards |
| [Protection](docs/screenshots/protection.png) | Run and verify existing Hyper Backup jobs, browse versions and recover individual files without overwriting, manage snapshot schedules, visibility, locks and descriptions, capture or roll back with a safety snapshot, pause and resume Cloud Sync | Configuring new repositories, replication relationships, sync providers and full-system restores |
| [Operations](docs/screenshots/scheduler.png) | Filter, page and export logs, inspect processes, run or toggle existing scheduled tasks and inspect history, track [background jobs](docs/screenshots/jobs.png), view live graphs and recorded CPU and RAM history | Creating custom tasks, enabling DSM history recording and unsupported log sources |
| [Containers](docs/screenshots/docker.png) | Containers, images, resource usage, logs and lifecycle controls | Building images and configuring new projects or networks |
| [Packages](docs/screenshots/packages.png) | Installed packages, start and stop, catalog, confirmed quick installs and updates of eligible Synology packages | Removal, paid or third-party packages, missing dependencies, conflicts and interactive installers |

### Application compatibility

[Applications](docs/screenshots/applications.png) reads the signed-in user's DSM launch metadata. DSUI interprets package IDs, application classes, portal aliases and URL entries. It maps known classes to its own views. This includes File Station, Universal Search through Files, Docker and Container Manager, Hyper Backup, Snapshot Replication, Cloud Sync, Log Center and SMB settings. Download Station has a queue and Synology Photos has an album browser. These are selected workflows within each app.

Compatible HTTPS portals on the DSM origin can open in a sandboxed frame. Other HTTPS ports on the same NAS open in a new tab. Sites with frame restrictions such as `X-Frame-Options: SAMEORIGIN` may require **Open portal**. Applications dependent on DSM's desktop runtime open through **Open in DSM** and may ask you to sign in separately. DSUI does not evaluate arbitrary package JavaScript or reproduce the entire Ext JS runtime. External sites and unrecognized launchers may be omitted.

### Guest links

Set `DSUI_PUBLIC_SHARE_KEY` to a private, random value of at least 32 characters for links that survive a restart. Otherwise links use an ephemeral key. Optional `DSUI_PUBLIC_ORIGIN` selects a separate guest origin. Preserve that origin's Host header at the reverse proxy and keep the management origin private. Use a distinct guest hostname and restrict the proxy to the guest page, static assets and guest API routes. Changing the key invalidates DSUI links. Revoke the underlying share in DSM to disable its original URL too.

DSUI encrypts link metadata in a URL fragment. Anyone with the link can use the guest permissions granted by DSM. The download proxy uses the guest flow with no owner session. Simple downloads work when DSM provides a compatible guest download path. Password prompts, upload requests and some folder downloads require access to the DSM guest portal.

### Account policy and API clients

The optional policy applies to traffic reaching DSUI. It does not change DSM login settings or restrict direct access to the NAS. To require traffic through DSUI, configure network access separately.

1. Copy [policy.example.json](policy.example.json) to `policy.json`. Replace the example names and networks with your own. Use lowercase, normalized DSM account names, including any permitted aliases.
2. Set `COMPOSE_FILE=compose.yaml:compose.policy.yaml` in `.env`. For private TLS use `compose.yaml:compose.tls.yaml:compose.policy.yaml`. Recreate the container after changes.
3. Keep `defaultInteractive` false to deny unlisted accounts. Each listed account defaults to interactive access. Use `interactive: false` for API-only accounts, `api: true` with an explicit `from` list of IPs or CIDRs for service clients, or `blocked: true` to disable both. DSM still determines what each account can do.
4. When using a proxy, trust only the actual proxy addresses in `trustedProxies`. Make the proxy overwrite `X-Real-IP` with the client IP. Check the peer address seen from the container, particularly with Docker port forwarding.

The optional WebAPI gateway is off by default. For a compatible client, use the DSUI HTTPS host and port with the client's existing DSM credentials. It supports discovery, form-based POST login, IP-bound opaque sessions, GET and form requests to supported DSM-advertised CGI paths, and logout. Browser requests, arbitrary destinations, compound API calls and multipart uploads through this gateway are unsupported. The gateway can forward **writes** with the DSM account's privileges. An API-only login setting does not reduce those privileges.

## Verification

Read-only checks on a DS1813+ running DSM 7.1.1 Update 10 covered login, roles, application registration, package inventory and catalog, file listing, system and storage, protection status, operations and administrative reads. Recorded history was disabled on this NAS. The checks left it disabled. Configuration changes, storage and recovery operations, package installs, Download Station and Photos were tested with fixtures. The Python DSM client completed discovery, login, an information query and logout against a simulated NAS through DSUI. A full Home Assistant installation was not exercised.

The [original gap analysis](docs/DSM-COVERAGE.md) is a historical record. The screenshots use demo data.

## Development and checks

Use Node 24. The following Docker command installs project dependencies, runs the unit tests and builds the production assets.

```sh
docker run --rm --init --memory=1g --cpus=1.5 --user "$(id -u):$(id -g)" \
  --label owner=harbor-nas --label "worktree=$PWD" -e HOME=/tmp \
  -e NODE_OPTIONS=--max-old-space-size=640 -v "$PWD:/app" -w /app node:24-slim \
  sh -c 'npm ci && npm test && npm run build'
```

With a build in `dist/`, run `npm run test:ui` in a Playwright environment with Chromium installed. Set `CHROMIUM_PATH` if using a custom browser executable. The tests serve the build from disk and intercept all API traffic with demo data and mock responses. They do not need a running server or a NAS.

The React and TypeScript client uses Base UI controls, cmdk for search, TanStack Query for DSM reads and writes, and TanStack Table and Virtual for list views. The Node gateway permits a defined set of operations against one configured DSM origin. The settings registry is in [server/settings.ts](server/settings.ts). The DSM transport and response mapping are in [server/dsm.ts](server/dsm.ts). The browser calls and demo data share one interface in [src/store.ts](src/store.ts).

The implementation was checked against the [DSM application configuration guide](https://help.synology.com/developer-guide/integrate_dsm/config.html), the [Synology DSM login guide](https://kb.synology.com/en-global/DG/DSM_Login_Web_API_Guide/2), [File Station API guide](https://global.download.synology.com/download/Document/Software/DeveloperGuide/Package/FileStation/All/enu/Synology_File_Station_API_Guide.pdf), [py-synologydsm-api](https://github.com/mib1185/py-synologydsm-api), [synology-api](https://github.com/N4S4/synology-api), [published response schemas](https://github.mikespub.net/synology/tools/schemas/) and [community DSM API notes](https://github.com/akari-sora/synology-nas-cli/blob/main/docs/DSM-API-NOTES.md). Many DSM Core endpoints are version-specific.
