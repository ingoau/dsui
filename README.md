# Harbor

Harbor is a web console for Synology DSM. It uses one responsive page with a sidebar, a searchable control panel and direct links to each view.

[Overview](docs/screenshots/overview.png) · [Phone](docs/screenshots/mobile.png) · [Command palette](docs/screenshots/command-palette.png) · [Control panel](docs/screenshots/control-panel.png) · [Dark theme](docs/screenshots/dark.png)

## Run with Docker Compose

This workspace already has a local connection configuration. Start the console from the project directory.

```sh
docker compose up --build -d
docker compose port harbor 8080
```

Open the reported loopback address in a browser on the Docker host, or use the T3 preview for that port. Sign in using a DSM account and a two-factor code if enabled. Choose **Explore demo** on the sign-in page to try the interface without sending any file or settings changes to the NAS.

Stop the service with `docker compose down`. The service has no database or named volumes. It binds to loopback. To use it from a phone, use a trusted HTTPS reverse proxy connected to that loopback port and set `PUBLIC_ORIGIN` to the exact external origin, including a nonstandard port if applicable. Restart Compose after changing configuration.

### Fresh checkout

Without `DSM_URL`, Harbor runs in demo mode. For live use, create a local `.env` file using the following format. Choose a unique project name and a free port per checkout. Leaving `APP_PORT` unset assigns a port automatically.

```dotenv
COMPOSE_PROJECT_NAME=harbor-my-worktree
DSM_URL=https://diskstation.example.org:5001
```

When the NAS has a private certificate, put its verified PEM certificate or CA in `dsm.crt` and add the following settings. Use the DNS name in your certificate for `DSM_TLS_NAME`. The URL can use the LAN IP in this setup.

```dotenv
COMPOSE_FILE=compose.yaml:compose.tls.yaml
DSM_TLS_NAME=synology
```

Replace a pinned leaf certificate when DSM renews it. Recreate the service to read the new certificate. HTTP to DSM requires `ALLOW_HTTP_DSM=true` and sends credentials without transport encryption. Prefer HTTPS on both connections.

Keep credentials out of configuration files. The gateway discovers the NAS APIs at login and keeps DSM session identifiers in server memory. Browsers get an opaque HTTP-only session cookie. Logging out invalidates the local session and requests DSM logout. The server expires sessions after 30 minutes without requests. A visible overview polls DSM. Sign out before leaving the browser unattended.

## Navigation

- Press **⌘ K** or **Ctrl K** to search pages, settings, shares and actions. Use the arrow keys and Enter. **/** opens search and **?** shows all shortcuts.
- Press **G**, then **O**, **F**, **S**, **R**, **A**, **U**, **N** or **C** to jump to overview, files, storage, resources, activity, users, network or Control Panel. **[** toggles navigation.
- Control Panel has its own sidebar. Search by panel or setting name, follow a direct link, or use **Main navigation** to return to your previous page. On small screens, open the navigation drawer to switch settings.
- Use the sort selector and arrow to order a list. **Visible columns** changes which details appear in each view. **Reset view** restores its defaults. Harbor remembers these choices in the browser for each account.
- Choose **Customize** to order or hide overview widgets. Click a numbered drive to see its individual details. Pin folders from File manager or Quick access.
- Preferences include theme, accent, density and polling interval. Layout and pins are stored in the current browser per NAS and account.
- Network and resource history accumulates while the page is open. Harbor keeps up to one day of samples in memory. Recent folder and settings reads are cached for 15 seconds. Use **Reload settings** on a settings page to discard edits and fetch a fresh copy.

## Coverage

The read-only integration check on a DS1813+ running DSM 7.1.1 Update 10 succeeded for all ten overview and management resources, file shares, directory listing, group members, share permissions, snapshots and 70 of the 71 configured settings panels. DSM rejected LED brightness with code 3790. The panel definitions matched 145 editable fields in 46 panels. These counts describe reads and field matching. **No live write operations were tested.** Other models, permissions and DSM releases may return different fields.

| Area | Available in Harbor | Still uses DSM |
| --- | --- | --- |
| System | Health, device data, drive details, pools, volumes, resource graphs, connections, recent system log, restart and shutdown | Storage provisioning, drive repair, S.M.A.R.T. scheduling, firmware installation and restore |
| File manager | Browse, filter, sort, pin, create folders, rename, copy, move, delete, upload and download | Bulk operations, sharing links, archives and large transfers |
| Access | Create users, groups and shares, enable or disable accounts, manage membership, inspect local share permissions and snapshots | Editing ACLs, custom privileges, snapshot restore and account deletion |
| Control Panel | Searchable file services, access, network, security, hardware, power, regional, notification and application settings | Read-only fields, nested policies, certificates, firewall rule editing, scheduled task editing and unsupported modules |
| Packages | List installed packages and start or stop supported packages | Installation, removal and package-specific interfaces |

Harbor links to DSM for additional controls. DSM may ask you to sign in separately. An API advertised by the NAS can still reject a write or require additional authentication. A settings save checks for conflicting changes, submits the selected panel and reads the result back. If a network change disconnects the NAS, check DSM directly before retrying.

Uploads are limited to one file under 64 MiB. Downloads use browser memory. File operations that continue beyond the initial status checks can be monitored in File Station. Demo changes to files, groups and settings reset on reload.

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

The implementation was checked against the [Synology DSM login guide](https://kb.synology.com/en-global/DG/DSM_Login_Web_API_Guide/2), [File Station API guide](https://global.download.synology.com/download/Document/Software/DeveloperGuide/Package/FileStation/All/enu/Synology_File_Station_API_Guide.pdf), [py-synologydsm-api](https://github.com/mib1185/py-synologydsm-api), [synology-api](https://github.com/N4S4/synology-api), [published response schemas](https://github.mikespub.net/synology/tools/schemas/) and [community DSM API notes](https://github.com/akari-sora/synology-nas-cli/blob/main/docs/DSM-API-NOTES.md). Many DSM Core endpoints are version-specific.
