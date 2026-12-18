# Historical DSM coverage audit

See [current DSUI coverage](../README.md#coverage) for implemented features and outstanding limitations.

This audit compares Harbor at `6b42fe6` with DSM 7.1.1 Update 10 on a DS1813+. It covers the existing console before the headless UI migration. No settings, package controls, file writes, power actions or recovery operations were exercised on the NAS. The package and share inventory, account information and raw responses are excluded.

## What to build first

1. **Recovery and maintenance.** Show the last successful backup per task, snapshot coverage per share, failures, scheduled tests and data scrubbing. Distinguish no configured jobs from an unavailable service, a failed request or insufficient permissions. Give each warning a route to the right DSM tool. A green volume status says nothing about the existence of a recoverable copy.
2. **Complete the file explorer.** Add streaming transfers with progress, large uploads, multi-select, search across folders, sharing links and recycle-bin restore. These are common reasons to leave Harbor in the middle of a file operation.
3. **Explain and manage access.** Show user and group assignments together, explain how a user got access and flag custom ACLs. Add reviewed permission changes, share-level NFS rules and quotas. Keep DSM as the destination for rules Harbor cannot interpret.
4. **Give incidents a timeline.** Add paged system, connection and transfer logs, time and user filters, export, persistent resource history and a process list. A blocked login, disk warning or slow transfer should lead to the corresponding details.
5. **Launch installed applications.** Index verified launches in the command palette. Add native views for the parts of frequently used applications that provide value across the console, such as failed backup jobs and sync errors. Leave infrequent wizards with the vendor until they can be tested properly.

## What a user can do

The right column includes operations outside Harbor's native interface. Availability in DSM still depends on the model, package, volume type and the account's permissions.

| Area | Harbor today | Where a user still leaves Harbor |
| --- | --- | --- |
| Storage | Pool, volume, drive, capacity, temperature and reported S.M.A.R.T. status | S.M.A.R.T. tests and history, scrub schedules, adding or replacing drives, pool repair, expansion, spare and cache setup |
| Backup and snapshots | Inspect a share's snapshot list | Backup jobs, health and retention, snapshot schedules, version browsing, replication, recovery, restore testing |
| Files | Browse, filter the current folder, sort, pin, create folders, rename, move, copy, delete, upload and download | Multi-select, recursive search, archive tools, link sharing, file ACLs, previews, recycle-bin restore, full transfer queue. Uploads are buffered and the whole request is capped at 64 MiB. Downloads become browser blobs |
| Shared folders | Create a share, inspect local user and group permission rows | Edit ACLs, NFS export rules, share encryption and keys, quotas, changing the volume, editing an existing share's recycle-bin policy |
| Accounts | List and create local users and groups, enable or disable users, change group membership | Edit an existing profile, reset passwords, manage personal MFA, delete accounts, configure directory integration and per-app privileges |
| Network | Interface status, selected DNS and portal controls, selected QuickConnect options | Configure individual interfaces, DHCP or static addressing, VLANs, bonds, routes, VPN clients and traffic control. The router toggle only covers QuickConnect UPnP |
| Security | Selected login controls, auto-block thresholds, SSH, firewall switch, certificate inventory and profile names | Firewall rule editor, active profile management, allow/block list changes, certificate issuance, renewal and assignment, TLS profiles |
| Monitoring | Current connections, live samples and the latest 200 system log entries | Process inspection, terminating sessions, connection and transfer log browsing, log export, historical samples beyond the open session |
| System | Selected power, regional, notification and hardware settings, restart and shutdown controls | Power schedules, creating or running scheduled tasks, update installation, configuration backup and restore, notification routing and webhook configuration |
| Packages | Installed package list and start/stop controls where supported | Installing, updating, repairing or removing packages and most package-specific interfaces |

Primary code evidence is in the [DSM read definitions](../server/dsm.ts), [operation handlers](../server/operations.ts), [HTTP gateway](../server/index.ts), [file interface](../src/Files.tsx), [management views](../src/Management.tsx) and [client data store](../src/store.ts). Synology describes the corresponding workflows in the [DSM 7.1 User Guide](https://global.download.synology.com/download/Document/Software/UserGuide/Os/DSM/7.1/enu/Syno_UsersGuide_NAServer_7.1_enu.pdf), [Storage Manager](https://kb.synology.com/index.php/en-uk/DSM/help/DSM/StorageManager/storage_pool_data_scrubbing?version=7), [NFS permissions](https://kb.synology.com/en-global/DSM/help/DSM/AdminCenter/file_share_privilege_nfs) and [Log Center](https://kb.synology.com/en-global/DSM/help/LogCenter/logcenter_search).

## Control Panel field audit

Of 71 Harbor panels, 46 had at least one matching editor, 24 returned data for inspection only and one failed. The numbers in parentheses count the 145 values matching the [registered fields and validators](../server/settings.ts). They measure the UI's ability to present a control. Successful writes and complete coverage of the corresponding DSM page remain unverified. A successful list request can return zero entries.

| Section | Panels with matching editors | Inspection only | Read failed |
| --- | --- | --- | --- |
| File services | SMB (17), AFP (2), NFS (3), FTP & FTPS (6), SFTP (2), Bonjour & Time Machine (2), WS-Discovery (1), Fast file clone (1), File transfer logs (6), FTP permissions (5), Advanced NFS options (4) | rsync accounts, NFS identity mapping | — |
| Users & access | User home service (2), Password policy (2), Password expiration (3), Single sign-on (3) | Domain, Application privileges, LDAP client, Reserved usernames, Group settings | — |
| Network | General & DNS (6), Proxy server (5), QuickConnect (1), Router port forwarding (1), Login portal & DSM ports (6), Open vSwitch (1), HTTP compression (1) | Dynamic DNS, Reverse proxy, QuickConnect permissions | — |
| Security | Firewall (1), Auto block (4), Account protection (7), Session security (4), Terminal & SSH (4), Frame protection (1), Security Advisor schedule (4) | Certificates, TLS & SSL profiles, Firewall profiles, Trusted proxies, Allowed IP addresses, Blocked IP addresses | — |
| Hardware & power | Fan speed (1), Power recovery & Wake on LAN (5), HDD hibernation (3), Beep control (5), UPS (2), Memory compression (1), External storage settings (2) | External drives, Printers | LED brightness |
| System | Time & regional options (4), NTP server (1), Language (1), Reset button (1), Date & time formats (2) | Task scheduler, Update & restore | — |
| Notifications | Email delivery (4), Push service (1), SMS delivery (3) | Webhooks, Notification rules, Paired mobile devices | — |
| Applications | Package Center (3), Application title bar (1) | Application portal | — |

A few examples explain why a panel count overstates coverage. The firewall panel has one editable switch. Its profile list gives no rule editor. System update preferences do not install firmware. File transfer logging switches do not provide a log viewer. Four registered fields across Auto Block, UPS and Advanced NFS did not match the returned data or validators. DSM rejected the LED brightness read with code 3790.

## How to support applications

[DSM package metadata](https://global.download.synology.com/download/Document/Software/DeveloperGuide/Os/DSM/All/enu/DSM_Developer_Guide_7_enu.pdf#page=44) includes application names, preferred launch names and optional pages. The [application configuration format](https://help.synology.com/developer-guide/integrate_dsm/config.html) also permits URL launches. These identify destinations. The documentation does not define a portable UI component that Harbor can mount. A package's list of DSM classes can include controllers, tray items and internal views, so the raw list is unsuitable as an app menu.

| Destination | Recommended behavior |
| --- | --- |
| Independent web UI or [Login Portal](https://kb.synology.com/index.php/en-us/DSM/help/DSM/AdminCenter/system_login_portal_applications?version=7) alias | Open the verified HTTPS URL. Offer an inline view only if the app explicitly permits Harbor, the login flow works and a top-level fallback remains available |
| Application hosted by DSM | Resolve the app's intended entry point for the signed-in user and open it in DSM. Keep a small tested mapping for applications whose preferred launch target cannot be discovered. Verify the actual destination after login, since HTTP 200 can be the DSM login shell |
| Background service, runtime or helper | Show service information and only the controls DSM permits. Omit the Open action if there is no independent UI |
| Frequently used workflow with a reliable API | Build the relevant Harbor view, integrate it into search and overview, and provide a link for advanced operations |

The tested DSM index and File Station launch responses both set `X-Frame-Options: SAMEORIGIN` and CSP `frame-ancestors 'self'`. Harbor is served from a different origin and also currently limits outgoing frames through its own default CSP. Synology provides [site-specific embedding controls](https://kb.synology.com/index.php/en-us/DSM/help/DSM/AdminCenter/connection_security_security?version=7). Permitting a frame still leaves DSM navigation and authentication in that frame. A frame can show a complete page but cannot extract an individual DSM window as a Harbor component. See [browser framing rules](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors).

Keep Harbor's server-side DSM session separate from the browser's DSM session. Never put a session ID or SynoToken in a launch link. Avoid removing response protections or serving arbitrary package code on Harbor's origin. Prefer a top-level sign-in when the browser needs its own session.
