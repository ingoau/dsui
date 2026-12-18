# Using DSUI

[Setup and configuration](setup.md) · [DSUI](../README.md)

[Dark overview](screenshots/dark.png) · [Light overview](screenshots/overview.png) · [Phone](screenshots/mobile.png) · [Navigation](screenshots/mobile-nav.png) · [Command palette](screenshots/command-palette.png) · [Control Panel](screenshots/control-panel.png)

## Navigation

- **⌘ K** or **Ctrl K** opens search. Find a view, app, setting, folder or action. Use the arrow keys and **Enter** or press **Shift Enter** to search the NAS for files. **/** opens search and **?** shows shortcuts.
- Press **G**, then **O**, **F**, **S**, **R**, **A**, **U**, **N** or **C** to open overview, files, storage, resources, activity, users, network or Control Panel. **[** toggles navigation.
- [Customize sidebar](screenshots/sidebar-editor.png) opens the editor in place. Drag links or use **Alt ↑** and **Alt ↓**. Management has a fixed order. Show or hide individual links or the whole section. Control Panel replaces the main navigation with settings. Files has a folder tree. Phones use a navigation drawer.
- Select your name for the [account menu](screenshots/account.png), including preferences, keyboard shortcuts and sign out.
- **Customize** reorders and hides overview widgets. Preferences include theme, accent, density and polling interval. List controls change sorting and visible columns. Preferences, pins and the last time you checked notifications stay in this browser’s local storage, keyed by the DSM URL and account. A change to `DSM_PUBLIC_URL` selects a different set of preferences.

## Coverage

Controls depend on the account's permissions, the model and the APIs exposed by DSM and installed packages. DSUI checks the current state before sensitive changes. DSM can still reject a request. After an interrupted write, check the result directly in DSM before retrying.

| Area | In DSUI | Use DSM for |
| --- | --- | --- |
| [Files](screenshots/files.png) | Folder tree, multi-select, create, rename, bulk copy and move, delete, conflict handling, recycle-bin recovery, search across shares, streaming transfers, sharing links and file requests | Archive tools, unsupported guest downloads and guest upload forms |
| [Sharing links](screenshots/sharing.png) | Find, filter, copy and revoke links and upload requests. Create links from Files. | Password prompts and guest uploads through File Station |
| [Resources](screenshots/resources.png) | Compare charts at a common time, inspect peaks and averages, pause live readings and review busy processes, interfaces and connected clients | Enabling historical data recording |
| [Storage](screenshots/storage.png) | Pools, volumes and drives, quick and extended S.M.A.R.T. tests, run or toggle existing tests, scrub controls, eligible single-drive replacement and degraded pool repair with typed confirmation | New pools, multi-drive changes, unsupported RAID layouts and new test schedules |
| [Access](screenshots/admin.png) | Local users and groups, passwords, membership, [shared folder creation](screenshots/create-share.png), network visibility, recycle bin settings, permissions, share-root Windows ACLs, NFS rules and quotas | Domain administration, recursive ACL changes and unsupported custom rules |
| [Control Panel](screenshots/control-panel.png) | Searchable settings, [file transfer logging](screenshots/transferlogs.png), secondary interfaces, MTU, VLAN and bond controls, firewall rule editing, default certificate selection, reverse proxies, notifications and power schedules | Management interface changes, certificate import and issuance, new notification provider setup, firmware upgrades and advanced wizards |
| [Protection](screenshots/protection.png) | Run and verify existing Hyper Backup jobs, browse versions and recover individual files without overwriting, manage snapshot schedules, visibility, locks and descriptions, capture or roll back with a safety snapshot, pause and resume Cloud Sync | Configuring new repositories, replication relationships, sync providers and full-system restores |
| [Operations](screenshots/scheduler.png) | Filter, page and export logs, inspect processes, run or toggle existing scheduled tasks and inspect history, track [background jobs](screenshots/jobs.png), view live graphs and recorded CPU and RAM history | Creating custom tasks, enabling DSM history recording and unsupported log sources |
| [Containers](screenshots/docker.png) | Containers, images, resource usage, logs and lifecycle controls | Building images and configuring new projects or networks |
| [Packages](screenshots/packages.png) | Installed packages, start and stop, catalog, quick installs and updates with progress or version checks for eligible Synology packages | Removal, paid or third-party packages, missing dependencies, conflicts and interactive installers |

On a phone, the [Files toolbar](screenshots/m-files.png) puts navigation and file actions above the list. The [Users list](screenshots/m-admin.png) keeps edits under the three-dot menu. When [creating a shared folder](screenshots/m-create-share.png), choose a volume, set visibility and choose who can access the recycle bin. Hiding a folder in network browsing does not revoke access.

### Application compatibility

[Applications](screenshots/applications.png) reads the signed-in user's DSM launch metadata. DSUI interprets package IDs, application classes, portal aliases and URL entries. It maps known classes to its own views. This includes File Station, Universal Search through Files, Docker and Container Manager, Hyper Backup, Snapshot Replication, Cloud Sync, Log Center and SMB settings. Download Station has a queue and Synology Photos has an album browser. These are selected workflows within each app.

Compatible HTTPS portals on the DSM origin can open in a sandboxed frame. Other HTTPS ports on the same NAS open in a new tab. Sites with frame restrictions such as `X-Frame-Options: SAMEORIGIN` may require **Open portal**. Applications dependent on DSM's desktop runtime open through **Open in DSM** and may ask you to sign in separately. DSUI does not evaluate arbitrary package JavaScript or reproduce the entire Ext JS runtime. External sites and unrecognized launchers may be omitted.

## Verification

Read-only checks on a DS1813+ running DSM 7.1.1 Update 10 covered login, roles, application registration, package inventory and catalog, file listing, system and storage, protection status, operations and administrative reads. Recorded history was disabled on this NAS. The checks left it disabled. Configuration changes, storage and recovery operations, package installs, Download Station and Photos were tested with fixtures. The Python DSM client completed discovery, login, an information query and logout against a simulated NAS through DSUI. A full Home Assistant installation was not exercised.

The [original gap analysis](DSM-COVERAGE.md) is a historical record. The screenshots use demo data.

## Development and checks

Use Node 24. The following Docker command installs project dependencies, runs the unit tests and builds the production assets.

```sh
docker run --rm --init --memory=1g --cpus=1.5 --user "$(id -u):$(id -g)" \
  --label owner=dsui --label "worktree=$PWD" -e HOME=/tmp \
  -e NODE_OPTIONS=--max-old-space-size=640 -v "$PWD:/app" -w /app node:24-slim \
  sh -c 'npm ci && npm test && npm run build'
```

With a build in `dist/`, run `npm run test:ui` in a Playwright environment with Chromium installed. Set `CHROMIUM_PATH` if using a custom browser executable. The tests serve the build from disk and intercept all API traffic with demo data and mock responses. They do not need a running server or a NAS.

The React and TypeScript client uses Base UI controls, cmdk for search, TanStack Query for DSM reads and writes, and TanStack Table and Virtual for list views. The Node gateway permits a defined set of operations against one configured DSM origin. The settings registry is in [server/settings.ts](../server/settings.ts). The DSM transport and response mapping are in [server/dsm.ts](../server/dsm.ts). The browser calls and demo data share one interface in [src/store.ts](../src/store.ts).

The implementation was checked against the [DSM application configuration guide](https://help.synology.com/developer-guide/integrate_dsm/config.html), the [Synology DSM login guide](https://kb.synology.com/en-global/DG/DSM_Login_Web_API_Guide/2), [File Station API guide](https://global.download.synology.com/download/Document/Software/DeveloperGuide/Package/FileStation/All/enu/Synology_File_Station_API_Guide.pdf), [py-synologydsm-api](https://github.com/mib1185/py-synologydsm-api), [synology-api](https://github.com/N4S4/synology-api), [published response schemas](https://github.mikespub.net/synology/tools/schemas/) and [community DSM API notes](https://github.com/akari-sora/synology-nas-cli/blob/main/docs/DSM-API-NOTES.md). Many DSM Core endpoints are version-specific.
