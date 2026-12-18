import { Monitor } from './Monitor'
import { Rows, useList, type ListKind } from './List'
import { usePanel, useDetail } from './store'
import { useEffect, useState, useRef, type ReactNode } from 'react'
import {
  Plus,
  ChevronRight,
  ShieldCheck,
  Folder,
  Network,
  PanelsTopLeft,
  Users,
  Settings2,
  Lock,
  Search,
  Bell,
  ArrowLeft,
  RefreshCw,
  X,
  Box,
  PlugZap,
  UserRound,
  FolderCog,
  Ban,
  ChevronDown,
} from 'lucide-react'
import { panels as settings, options, validValue, type Panel } from '../server/settings.ts'
import { AccessDialog, AdminLink, AdminTable, EmptyState, StaleError } from './Admin'
import { PinLink } from './Sidebar'
import { isAdmin, sidebarTitle } from './navigation'
import { adminPanels, type AdminArea } from './AdminFields'
import {
  useApp,
  Wait,
  AccountTabs,
  RowActions,
  type RowAction,
  Choice,
  Dialog,
  Switch,
  ErrorBox,
  DSMlink,
  Action,
  Status,
  CardHead,
} from './ui'
import { HealthCard, ActivityRow } from './Dashboard'
import { go, nice, bytes } from './format'
import { canonicalAccount, sameAccount, type Data } from '../server/model.ts'
import './settings.css'
const panels = [...settings, ...adminPanels]
// Friendly names for DSM codes that the server accepts as free text.
const displayChoices: Record<string, Record<string, string>> = {
  language: {
    def: 'Same as browser',
    enu: 'English',
    ger: 'Deutsch',
    fre: 'Français',
    ita: 'Italiano',
    spn: 'Español',
    nld: 'Nederlands',
    dan: 'Dansk',
    nor: 'Norsk',
    sve: 'Svenska',
    plk: 'Polski',
    csy: 'Čeština',
    hun: 'Magyar',
    rus: 'Русский',
    trk: 'Türkçe',
    ptb: 'Português (Brasil)',
    ptg: 'Português (Europeu)',
    jpn: '日本語',
    krn: '한국어',
    chs: '简体中文',
    cht: '繁體中文',
    tha: 'ไทย',
  },
}
const writeScreens = new Set(['powerSchedule', 'cert', 'reverse', 'ethernet', 'bonds'])
const adminScreens = new Set([...writeScreens, 'rules', 'webhooks'])
// DSUI lists these settings without editing them; DSM still can.
const readOnlyHint = 'Read only in DSUI. Change it in DSM.'
function ReadOnlyLock() {
  return (
    <Lock className="readOnlyLock" role="img" aria-label={readOnlyHint}>
      <title>{readOnlyHint}</title>
    </Lock>
  )
}
const names: Record<string, string> = {
  enable_samba: 'Enable SMB file service',
  enable_nfs: 'Enable NFS',
  enable_nfs_v4: 'Enable NFSv4',
  enable_afp: 'Enable AFP',
  enable_ssh: 'Enable SSH',
  enable_telnet: 'Enable Telnet',
  enable_ftp: 'Enable FTP',
  enable_ftps: 'Enable FTPS',
  smb_min_protocol: 'Minimum SMB protocol',
  smb_max_protocol: 'Maximum SMB protocol',
  ssh_port: 'SSH port',
  enable_csrf_protection: 'Enable CSRF protection',
  enable_https_redirect: 'Redirect HTTP to HTTPS',
  enable_hsts: 'Enable HSTS',
  portnum: 'Port number',
  rc_power_config: 'Restart automatically after a power failure',
  internal_hd_idletime: 'Internal drive idle time (minutes)',
  usb_idletime: 'USB drive idle time (minutes)',
  dual_fan_speed: 'Fan mode',
  dns_manual: 'Configure DNS manually',
  dns_primary: 'Preferred DNS server',
  dns_secondary: 'Alternative DNS server',
  enable_wstransfer: 'Enable WS-Discovery',
  enable_zram: 'Enable memory compression',
  default_vol: 'Default volume',
  within_mins: 'Time window (minutes)',
  expire_day: 'Days until unblocked',
  timeout: 'Timeout',
  enable_ip_conflict_detect: 'Detect IP conflicts',
  reflink_copy_enable: 'Enable fast file clone',
  workgroup: 'Workgroup',
  enable_access_based_share_enum: 'Hide folders users cannot open',
  enable_op_lock: 'Opportunistic locking',
  enable_smb2_leases: 'SMB2 leases',
  enable_enhance_log: 'Detailed SMB logging',
  enable_multichannel: 'SMB3 multichannel',
  enable_durable_handles: 'Durable handles',
  enable_local_master_browser: 'Local master browser',
  enable_dirsort: 'Directory sorting',
  disable_shadow_copy: 'Hide Previous Versions',
  enable_strict_sync: 'Strict sync',
  enable_msdfs: 'DFS referrals',
  enable_symlink: 'Follow symbolic links',
  enable_aio_read: 'Asynchronous reads',
  enable_disconnect_quick: 'Quick disconnect',
  nfs_v4_domain: 'NFSv4 domain',
  max_conn_per_ip: 'Connections per IP address',
  enable_ascii: 'ASCII transfer mode',
  enable_smb_time_machine: 'Time Machine over SMB',
  enable_afp_time_machine: 'Time Machine over AFP',
  enable_recycle_bin: 'Recycle bin',
  enable_reset_passwd_by_email: 'Allow password reset by email',
  password_expire_enable: 'Expire passwords',
  enable_login_prompt: 'Remind users at sign-in',
  enable_mail_notification: 'Email reminders',
  enable_sso: 'Enable single sign-on',
  sso_default_login: 'Use SSO as the default sign-in',
  server_name: 'Server name',
  ipv4_first: 'Prefer IPv4',
  server_alias: 'QuickConnect ID',
  enable_ssdp: 'Advertise with SSDP',
  enable_avahi: 'Advertise with Bonjour',
  enable_firewall: 'Enable firewall',
  enable_mail: 'Enable email notifications',
  attempts: 'Failed sign-in attempts',
  enable_expire: 'Unblock automatically',
  enable_log: 'Log hibernation events',
  fan_fail: 'Fan failure',
  volume_or_cache_crash: 'Volume or cache crash',
  poweron_beep: 'Power on',
  poweroff_beep: 'Power off',
  reset_beep: 'Reset button pressed',
  led_brightness: 'LED brightness',
  timezone: 'Time zone',
  send_welcome_mail: 'Send welcome email to new users',
  mobile_enable: 'Push notifications to mobile devices',
  enable_autoupdate: 'Update packages automatically',
  autoupdateall: 'Update all packages',
  autoupdateimportant: 'Install important updates only',
  anonymous: 'Allow anonymous FTP',
  anonymous_chroot: 'Confine anonymous users',
  anonymous_chroot_share: 'Anonymous root folder',
  enable_umask: 'Apply default UNIX permissions',
  user_chroot: 'Confine users to their home folders',
  unix_pri_enable: 'UNIX permissions',
  read_size: 'Read packet size',
  write_size: 'Write packet size',
  enable_ovs: 'Enable Open vSwitch',
  http_compression: 'Compress HTTP responses',
  enable_block: 'Block embedding on other sites',
  enableSchedule: 'Scan on a schedule',
  updateBeforeScan: 'Update checks before scanning',
  forbid_usb: 'Block USB storage',
  delalloc: 'Delayed allocation',
  retain_admin_pwd: 'Keep the admin password on reset',
  enable_sms: 'Enable SMS notifications',
  show_titlebar: 'Show title bar',
  enable_client: 'Enable LDAP client',
  base_dn: 'Base DN',
}
// Labels that only make sense on one panel, keyed by panel ID.
const panelNames: Record<string, Record<string, string>> = {
  transferlogs: {
    afp: 'AFP',
    cifs: 'SMB',
    filestation: 'File Station',
    ftp: 'FTP',
    tftp: 'TFTP',
    webdav: 'WebDAV',
  },
  protect: {
    enabled: 'Enable account protection',
    trust_try: 'Failed attempts',
    trust_minute: 'Within (minutes)',
    trust_lock: 'Lock for (minutes)',
    untrust_try: 'Failed attempts',
    untrust_minute: 'Within (minutes)',
    untrust_lock: 'Lock for (minutes)',
  },
  block: { enable: 'Enable auto block' },
  quick: { enabled: 'Enable QuickConnect' },
  upnp: { enabled: 'Configure router automatically' },
  home: { enable: 'Enable user home service' },
  proxy: { enable: 'Use a proxy server' },
  ups: { enable: 'Enable UPS support' },
  ntp: { enable: 'Serve time to network devices' },
  clock: { server: 'Time server' },
  ftp: { timeout: 'Idle timeout (seconds)' },
  session: { timeout: 'Sign-in timeout (minutes)' },
}
const acronyms =
  /\b(smb|nfs|dsm|dns|ip|ntp|lan|ups|ssh|ssl|tls|ftp|ftps|sftp|tftp|afp|cifs|usb|led|http|https|sso|id|dn|ldap|mtu|vlan|upnp|ddns|smtp|sms|uid|gid|url|api|nlm|csrf|hsts|ssdp|ovs|ntfs)\b/gi
const fieldLabel = (k: string) =>
  names[k] ||
  (/^(wol\d)$/.test(k)
    ? 'Wake on LAN ' + k.slice(3)
    : nice(k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase())
        .replace(acronyms, (s) => s.toUpperCase())
        .replace(/\bwebdav\b/i, 'WebDAV')
        .replace(/\bfilestation\b/i, 'File Station'))
const labelFor = (p: Panel | undefined, k: string) => (p && panelNames[p.id]?.[k]) || fieldLabel(k)

// One line under each page title saying what the page controls.
const about: Record<string, string> = {
  smb: 'File sharing for Windows, macOS and Linux computers over SMB.',
  afp: 'Apple Filing Protocol for older Macs. Current macOS versions use SMB.',
  nfs: 'Network File System access for Linux and UNIX clients.',
  ftp: 'Plain and TLS-encrypted FTP, with port, timeout and connection limits.',
  sftp: 'File transfer over SSH using DSM accounts and shared folder permissions.',
  bonjour: 'Advertise this NAS on the local network and accept Time Machine backups.',
  ws: 'Let Windows computers find this NAS in the File Explorer network view.',
  rsync: 'Accounts that rsync clients use to back up to this NAS.',
  reflink: 'Copy files on Btrfs volumes instantly by sharing data blocks.',
  transferlogs: 'Record file transfers in Log Center, per protocol.',
  ftpsecurity: 'Anonymous FTP access and the folders FTP users are confined to.',
  nfsadvanced: 'UNIX permissions, packet sizes and fixed ports for NFS.',
  nfsmap: 'How NFS client identities map to DSM accounts.',
  home: 'A private home folder for every user.',
  policy: 'How users can reset passwords and when they must change them.',
  expiry: 'When passwords expire and how users are reminded.',
  domain: 'Membership in a Windows or directory server domain.',
  sso: 'Sign in to DSM through an external identity provider.',
  privileges: 'Which users and groups can open each application.',
  ldap: 'Let users from an LDAP directory sign in.',
  names: 'Usernames that cannot be given to new accounts.',
  groups: 'Defaults that apply to user groups.',
  lan: 'Server name, default gateway and DNS servers.',
  proxy: 'Send outgoing HTTP and HTTPS requests through a proxy server.',
  quick: 'Reach this NAS from outside your network without port forwarding.',
  upnp: 'Let DSM open ports on a router that supports UPnP.',
  ddns: 'Hostnames that follow the public IP address of this NAS.',
  web: 'Ports, HTTPS behaviour and network discovery for DSM.',
  reverse: 'Forward incoming hostnames and ports to services on this NAS.',
  ovs: 'Virtual switching for virtual machines and containers.',
  quickaccess: 'Services that can be reached through QuickConnect.',
  compression: 'Compress DSM web responses to save bandwidth.',
  ethernet: 'Network interfaces, addresses and VLANs.',
  bonds: 'Combine network interfaces for throughput or failover.',
  firewall: 'Allow or deny connections by port, protocol and source address.',
  profiles: 'Saved sets of firewall rules.',
  block: 'Block IP addresses after repeated failed sign-ins.',
  protect: 'Lock out clients that fail to sign in too often.',
  session: 'Sign-in timeout, request forgery protection and IP checks.',
  cert: 'TLS certificates used by DSM and its services.',
  tls: 'Which TLS versions and ciphers HTTPS clients may use.',
  terminal: 'Command-line access over SSH or Telnet.',
  embed: 'Stop other websites from showing DSM inside a frame.',
  trusted: 'Reverse proxies whose forwarded client addresses DSM trusts.',
  scan: 'When Security Advisor runs its scheduled scan.',
  allow: 'Addresses that auto block never blocks.',
  deny: 'Addresses that auto block has blocked.',
  fan: 'Balance fan noise against cooling.',
  power: 'What happens after a power outage, and which ports can wake the NAS.',
  powerSchedule: 'Start up and shut down at set times.',
  sleep: 'Spin drives down after a period of inactivity.',
  alarm: 'Events that make the NAS beep.',
  led: 'Brightness of the front panel lights.',
  ups: 'Shut down safely when an attached UPS runs low.',
  usb: 'USB and eSATA drives attached to this NAS.',
  printers: 'Printers attached to this NAS.',
  ram: 'Compress memory to fit more in RAM.',
  storageusb: 'Defaults for attached USB storage.',
  clock: 'Time zone, time server and display formats.',
  ntp: 'Let other devices on your network sync their clocks to this NAS.',
  language: 'Display language for DSM.',
  tasks: 'Scheduled and triggered tasks.',
  updates: 'How DSM finds and installs updates.',
  reset: 'What the reset button on the NAS resets.',
  formats: 'How dates and times are shown.',
  email: 'The SMTP server and sender used for notification email.',
  sms: 'Send notifications by text message.',
  push: 'Send notifications to the DSM mobile app.',
  webhooks: 'Send notifications to chat services and webhooks.',
  rules: 'Which events send notifications.',
  mobile: 'Devices that receive push notifications.',
  portal: 'Aliases and ports for application portals.',
  pkg: 'Automatic updates for installed packages.',
  config: 'The title bar on application portal pages.',
}
const groupAbout: Record<string, string> = {
  'File services': 'Protocols for sharing folders with computers and devices.',
  'Users & access': 'Home folders, passwords and directory sign-in.',
  Network: 'Addresses, remote access and DSM ports.',
  Security: 'Firewall, sign-in protection and certificates.',
  'Hardware & power': 'Power, drives, fans and attached devices.',
  System: 'Time, language, updates and scheduled tasks.',
  Notifications: 'Where alerts are sent and which events send them.',
  Applications: 'Application portals and package updates.',
}
// Short help under a setting, keyed by "panel.key" or by key alone.
const hints: Record<string, string> = {
  workgroup: 'Should match the workgroup of Windows computers on your network.',
  smb_min_protocol: 'SMB1 is insecure. Allow it only for devices that need it.',
  enable_access_based_share_enum: 'Users only see shared folders they have permission to open.',
  enable_op_lock: 'Lets clients cache files locally for better performance.',
  enable_multichannel: 'Combines several network connections in one SMB session.',
  disable_shadow_copy: 'Hides snapshots from the Previous Versions tab in Windows.',
  'afp.enable_afp': 'Apple has deprecated AFP. Use SMB for current Macs.',
  enable_ftps: 'Encrypts FTP connections with TLS.',
  'ftp.portnum': 'FTP clients connect to port 21 by default.',
  'sftp.portnum': 'SFTP clients connect to port 22 by default.',
  'transferlogs.afp': 'Apple Filing Protocol',
  'transferlogs.cifs': 'Windows and macOS file sharing',
  'transferlogs.filestation': 'Uploads and downloads in File Station',
  'transferlogs.ftp': 'FTP and FTPS',
  'transferlogs.tftp': 'Trivial File Transfer Protocol',
  'transferlogs.webdav': 'WebDAV clients',
  reflink_copy_enable: 'Works on Btrfs volumes. Copies share data until either one changes.',
  enable_zram: 'Uses some processor time to make more memory available.',
  dns_manual: 'Use the servers below instead of the ones from DHCP.',
  enable_ip_conflict_detect: 'Warns when another device uses the same IP address.',
  enable_https_redirect: 'Sends HTTP visitors to the HTTPS port.',
  enable_hsts: 'Browsers keep using HTTPS after their first visit.',
  enable_ssh: 'Allows administrators to sign in from a terminal.',
  enable_telnet: 'Telnet sends passwords unencrypted. Prefer SSH.',
  enable_csrf_protection: 'Blocks forged requests from other websites.',
  skip_ip_checking: 'Keeps sessions when a client changes IP address. Less secure.',
  anonymous: 'Anyone can sign in without a password.',
  enable_firewall: 'Rules are listed below.',
  'block.enable_expire': 'Remove blocked addresses after the number of days below.',
  enable_mail: 'Recipients are listed below.',
  'quick.enabled': 'Uses Synology relay servers when a direct connection is not possible.',
  enable_recycle_bin: 'Deleted files in home folders go to a recycle bin.',
  unix_pri_enable: 'Apply UNIX permissions to files created over NFS.',
}
const hintFor = (p: Panel, k: string) => hints[p.id + '.' + k] ?? hints[k]
// Optional headed sections for longer forms. Keys that are not listed go in a final group.
const sections: Record<string, [string, string[]][]> = {
  smb: [
    ['Service', ['enable_samba', 'workgroup']],
    [
      'Protocol',
      [
        'smb_min_protocol',
        'smb_max_protocol',
        'enable_multichannel',
        'enable_smb2_leases',
        'enable_durable_handles',
        'enable_op_lock',
        'enable_aio_read',
        'enable_strict_sync',
      ],
    ],
  ],
  ftp: [
    ['Service', ['enable_ftp', 'enable_ftps', 'portnum']],
    ['Connections', ['timeout', 'max_conn_per_ip', 'enable_ascii']],
  ],
  lan: [
    ['General', ['server_name', 'gateway']],
    ['DNS', ['dns_manual', 'dns_primary', 'dns_secondary']],
  ],
  proxy: [
    ['Proxy', ['enable']],
    ['HTTP', ['http_host', 'http_port']],
    ['HTTPS', ['https_host', 'https_port']],
  ],
  web: [
    ['Ports', ['http_port', 'https_port']],
    ['HTTPS', ['enable_https_redirect', 'enable_hsts']],
    ['Discovery', ['enable_ssdp', 'enable_avahi']],
  ],
  block: [
    ['Blocking', ['enable', 'attempts', 'within_mins']],
    ['Expiry', ['enable_expire', 'expire_day']],
  ],
  protect: [
    ['Protection', ['enabled']],
    ['Trusted clients', ['trust_try', 'trust_minute', 'trust_lock']],
    ['Untrusted clients', ['untrust_try', 'untrust_minute', 'untrust_lock']],
  ],
  power: [
    ['Power recovery', ['rc_power_config']],
    ['Wake on LAN', ['wol1', 'wol2', 'wol3', 'wol4']],
  ],
  alarm: [['Beep when', []]],
  transferlogs: [['Log transfers made over', []]],
  pkg: [['Automatic updates', []]],
  scan: [['Schedule', []]],
}
function groupFields(p: Panel, keys: string[]): [string, string[]][] {
  const plan = sections[p.id]
  if (!plan) return [['', keys]]
  const used = new Set<string>()
  const groups = plan.map(([title, list]): [string, string[]] => {
    const picked = list.length ? list.filter((k) => keys.includes(k)) : keys.filter((k) => !used.has(k))
    picked.forEach((k) => used.add(k))
    return [title, picked]
  })
  const rest = keys.filter((k) => !used.has(k))
  if (rest.length) groups.push([plan.length > 1 ? 'Advanced' : '', rest])
  return groups.filter(([, list]) => list.length)
}
// Empty states for list-shaped read-only panels.
const emptyCopy: Record<string, [string, string?]> = {
  rsync: ['No rsync accounts', 'Accounts created in DSM for rsync clients appear here.'],
  ddns: ['No DDNS providers', 'Providers added in DSM appear here.'],
  privileges: ['No application privileges', 'Per-application access rules from DSM appear here.'],
  usb: ['No external drives', 'Connect a USB or eSATA drive to see it here.'],
  printers: ['No printers', 'Connect a printer to this NAS to see it here.'],
  nfsmap: ['No identity mappings', 'Mappings added in DSM appear here.'],
  names: ['No reserved usernames'],
  profiles: ['No firewall profiles'],
  allow: ['No allowed addresses', 'Addresses on this list are never blocked.'],
  deny: ['No blocked addresses', 'Addresses blocked after failed sign-ins appear here.'],
  mobile: ['No paired devices', 'Sign in to the DSM mobile app to receive push notifications.'],
  portal: ['No application portals'],
  trusted: ['No trusted proxies'],
  quickaccess: ['No services listed'],
}
const listMeta = new Set(['total', 'offset', 'limit', 'count'])
const titleKeys = ['name', 'title', 'display_name', 'username', 'user', 'hostname', 'host', 'ip', 'id']
const scalar = (v: unknown) => v == null || typeof v !== 'object'
const scalarList = (v: unknown): v is unknown[] => Array.isArray(v) && v.length > 0 && v.every(scalar)
const recordList = (v: unknown): v is unknown[] => Array.isArray(v) && !scalarList(v)
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)
function show(v: unknown, k?: string): string {
  if (v == null || v === '') return 'Not set'
  if (typeof v === 'boolean') return v ? 'On' : 'Off'
  const choices = k ? (options[k] ?? displayChoices[k]) : undefined
  if (choices) return choices[String(v)] ?? String(v)
  if (Array.isArray(v)) return v.length ? v.map((x) => show(x)).join(', ') : 'None'
  return String(v)
}
function itemTitle(v: any, i: number) {
  if (scalar(v)) return show(v)
  for (const k of titleKeys) if (v[k] != null && v[k] !== '' && scalar(v[k])) return String(v[k])
  return 'Entry ' + (i + 1)
}
function itemSummary(v: any, title: string) {
  if (scalar(v)) return ''
  return Object.entries(v)
    .filter(([, x]) => x !== '' && x != null && scalar(x) && String(x) !== title)
    .slice(0, 4)
    .map(([k, x]) => fieldLabel(k) + ': ' + show(x, k))
    .join(' · ')
}
function Value({ v, k }: { v: unknown; k?: string }) {
  if (v == null || v === '') return <span className="value muted">Not set</span>
  if (typeof v === 'boolean')
    return <span className={'value state' + (v ? ' on' : '')}>{v ? 'On' : 'Off'}</span>
  return <span className="value">{show(v, k)}</span>
}
function Records({ items, empty }: { items: unknown[]; empty?: [string, string?] }) {
  if (!items.length) return <EmptyState title={empty?.[0] ?? 'No entries'} detail={empty?.[1]} />
  return (
    <div className="records" role="list">
      {items.map((v, i) => {
        const title = itemTitle(v, i)
        const summary = itemSummary(v, title)
        return (
          <div className="row" role="listitem" key={i}>
            <div className="rowTitle">
              <b>{title}</b>
              {summary && <small>{summary}</small>}
            </div>
          </div>
        )
      })}
    </div>
  )
}
function Fields({ values, panel }: { values: any; panel?: Panel }) {
  const entries = Object.entries(values ?? {})
  if (!entries.length) return <EmptyState title="No values" />
  const list = Array.isArray(values)
  return (
    <div className="fields">
      {entries.map(([k, v]) => {
        const label = list ? itemTitle(v, +k) : labelFor(panel, k)
        if (!list && !scalar(v) && !scalarList(v))
          return (
            <section className="nested" key={k}>
              <h3>
                {label}
                <small>
                  {Array.isArray(v)
                    ? plural(v.length, 'entry', 'entries')
                    : plural(Object.keys(v as object).length, 'value')}
                </small>
              </h3>
              {Array.isArray(v) ? <Records items={v} /> : <Fields values={v} />}
            </section>
          )
        return (
          <div className="setting" key={k}>
            <b>{label}</b>
            {list ? <small className="value">{itemSummary(v, label)}</small> : <Value v={v} k={k} />}
          </div>
        )
      })}
    </div>
  )
}
// Read-only panels are usually one list ({ accounts: [...], total: 3 }) or a set of values.
function ReadOnlyValues({ panel: p, values }: { panel: Panel; values: any }) {
  const empty = emptyCopy[p.id]
  if (Array.isArray(values)) return <Records items={values} empty={empty} />
  const lists = Object.entries(values).filter(([, v]) => recordList(v))
  if (lists.length !== 1) return <Fields values={values} panel={p} />
  const [key, items] = lists[0] as [string, unknown[]]
  const rest = Object.fromEntries(Object.entries(values).filter(([k]) => k !== key && !listMeta.has(k)))
  const more = Object.keys(rest).length > 0
  return (
    <>
      {more && <Fields values={rest} panel={p} />}
      <section className="settingsGroup">
        {more && (
          <h2>
            {labelFor(p, key)}
            {items.length > 0 && <small>{items.length}</small>}
          </h2>
        )}
        <Records items={items} empty={empty} />
      </section>
    </>
  )
}
function PanelHeader({
  panel: p,
  opener,
  readOnly,
  children,
}: {
  panel: Panel
  opener?: ReactNode
  readOnly?: boolean
  children?: ReactNode
}) {
  const { modal } = useApp()
  return (
    <header className="pageHeading settingsHead">
      <div className="crumbs">
        <a href="#control">Control panel</a>
        <ChevronRight aria-hidden />
        <span>{p.group}</span>
      </div>
      <div className="titleLine">
        {opener}
        <h1>{p.title}</h1>
        {readOnly && (
          <span className="readOnlyTag" title={readOnlyHint}>
            <Lock aria-hidden />
            Read only
          </span>
        )}
        <div className="inline headActions">
          <button
            className="btn square mobile"
            title="Search"
            aria-label="Open command palette"
            onClick={() => modal('search')}
          >
            <Search />
          </button>
          <PinLink label={p.title} id={'control/' + p.id} className="btn square" />
          {children}
        </div>
      </div>
      {about[p.id] && <p className="lede">{about[p.id]}</p>}
    </header>
  )
}
function SettingsPanel({ panel: p, opener }: { panel: Panel; opener?: ReactNode }) {
  if (p.id === 'tasks')
    return (
      <div className="settingsPage">
        <PanelHeader panel={p} opener={opener}>
          <AdminLink id={p.id} />
        </PanelHeader>
        <Monitor />
      </div>
    )
  if (adminScreens.has(p.id))
    return (
      <div className="settingsPage">
        <PanelHeader panel={p} opener={opener} readOnly={!writeScreens.has(p.id)}>
          <AdminLink id={p.id} />
        </PanelHeader>
        <AdminTable key={p.id} area={p.id as AdminArea} />
      </div>
    )
  return <GenericSettings panel={p} opener={opener} />
}
function SettingControl({
  panel: p,
  k,
  value,
  saved,
  update,
}: {
  panel: Panel
  k: string
  value: any
  saved: any
  update: (k: string, v: unknown) => void
}) {
  const label = labelFor(p, k)
  const choices = options[k] ?? displayChoices[k]
  if (choices) {
    const entries = Object.entries(choices)
    // Keep a value DSM reports that this list does not know about selectable as-is.
    if (!Object.hasOwn(choices, String(value))) entries.push([String(value), String(value)])
    return (
      <Choice
        label={label}
        value={String(value)}
        change={(v) => update(k, typeof value === 'number' ? Number(v) : v)}
        options={entries}
      />
    )
  }
  if (typeof value === 'boolean') return <Switch label={label} checked={value} change={(v) => update(k, v)} />
  const number = typeof saved === 'number'
  return (
    <input
      aria-label={label}
      className={number ? 'numberField' : 'textField'}
      type={number ? 'number' : 'text'}
      value={value}
      onChange={(e) => update(k, number && e.target.value !== '' ? Number(e.target.value) : e.target.value)}
    />
  )
}
function GenericSettings({ panel: p, opener }: { panel: Panel; opener?: ReactNode }) {
  const { run, session } = useApp()
  const { data: saved, error, refetch, isFetching } = usePanel(p.id)
  const [changes, change] = useState<Record<string, any>>({})
  const canEdit = (k: string) => !!saved && validValue(p, k, saved[k])
  const fields = p.edit.filter(canEdit)
  const other = Object.fromEntries(
    Object.entries(saved ?? {}).filter(([k]) => !canEdit(k) && !(p.id === 'email' && k === 'mail')),
  )
  const pending = Object.keys(changes)
  const unavailable = session.mode === 'live' && !session.apis?.includes(p.api)
  const readOnly = saved ? !fields.length : !p.edit.length
  function update(k: string, v: unknown) {
    const next = { ...changes, [k]: v }
    if (saved?.[k] === v) delete next[k]
    change(next)
  }
  return (
    <div className="settingsPage">
      <PanelHeader panel={p} opener={opener} readOnly={readOnly}>
        <AdminLink id={p.id} />
        <button
          className="btn square"
          aria-label="Reload settings"
          title="Reload settings"
          disabled={isFetching}
          onClick={() => {
            change({})
            void refetch()
          }}
        >
          <RefreshCw className={isFetching ? 'spin' : ''} />
        </button>
      </PanelHeader>
      {!saved ? (
        error && unavailable ? (
          <EmptyState
            icon={Ban}
            title="Not available on this NAS"
            detail={'This DSM version does not provide ' + p.api + '.'}
          >
            <button className="btn" onClick={() => void refetch()}>
              Try again
            </button>
          </EmptyState>
        ) : (
          <ErrorBox error={error?.message} retry={() => void refetch()} />
        )
      ) : (
        <>
          {error && <StaleError message={error.message} retry={() => void refetch()} />}
          {fields.length > 0 && (
            <div className="settingsForm">
              {groupFields(p, fields).map(([title, keys]) => (
                <section className="settingsGroup" key={title || 'general'}>
                  {title && <h2>{title}</h2>}
                  {keys.map((k) => {
                    const hint = hintFor(p, k)
                    return (
                      <div className="setting" data-changed={k in changes || undefined} key={k}>
                        <div className="settingText">
                          <b>{labelFor(p, k)}</b>
                          {hint && <small>{hint}</small>}
                        </div>
                        <SettingControl
                          panel={p}
                          k={k}
                          value={changes[k] ?? saved[k]}
                          saved={saved[k]}
                          update={update}
                        />
                      </div>
                    )
                  })}
                </section>
              ))}
            </div>
          )}
          {pending.length > 0 && (
            <footer className="saveBar">
              <span className="saveCount">{plural(pending.length, 'unsaved change')}</span>
              <button className="btn" onClick={() => change({})}>
                Discard
              </button>
              <Action
                primary
                label="Apply changes"
                title={'Review ' + p.title}
                act={async () => {
                  await run('save', {
                    id: p.id,
                    changes,
                    previous: Object.fromEntries(pending.map((k) => [k, saved[k]])),
                  })
                  change({})
                }}
              >
                {['lan', 'web', 'firewall', 'proxy', 'quick'].includes(p.id) && (
                  <p className="danger">Changing network access can interrupt your connection.</p>
                )}
                <div className="fields reviewList">
                  {pending.map((k) => (
                    <div className="setting" key={k}>
                      <b>{labelFor(p, k)}</b>
                      <span className="value">
                        <span className="muted">{show(saved[k], k)}</span> → {show(changes[k], k)}
                      </span>
                    </div>
                  ))}
                </div>
              </Action>
            </footer>
          )}
          {Object.keys(other).length > 0 &&
            (fields.length ? (
              <details className="otherValues">
                <summary>
                  <ChevronDown aria-hidden />
                  Other values from DSM
                  <small>{plural(Object.keys(other).length, 'value')} · read only</small>
                </summary>
                <Fields values={other} panel={p} />
              </details>
            ) : (
              <div className="readOnlyValues">
                <ReadOnlyValues panel={p} values={Array.isArray(saved) ? saved : other} />
              </div>
            ))}
          {!Object.keys(saved).length && (
            <EmptyState
              title={emptyCopy[p.id]?.[0] ?? 'Nothing to show'}
              detail={emptyCopy[p.id]?.[1] ?? 'DSM returned no values for this setting.'}
            />
          )}
        </>
      )}
      {p.id === 'firewall' && (
        <section className="settingsSection">
          <AdminTable area="firewall" />
        </section>
      )}
      {p.id === 'email' && (
        <section className="settingsSection">
          <AdminTable area="recipients" />
        </section>
      )}
    </div>
  )
}
const groups = [...new Set(panels.map((p) => p.group))]
const groupIcons = [FolderCog, Users, Network, ShieldCheck, PlugZap, Settings2, Bell, Box]
function matchingPanels(filter: string, group?: string) {
  const words = filter.toLowerCase().trim().split(/\s+/)
  return panels.filter((p) => {
    if (group && p.group !== group) return false
    const text = [
      p.title,
      sidebarTitle(p),
      p.group,
      p.api,
      about[p.id] ?? '',
      ...p.edit.map(fieldLabel),
      ...p.edit.map((k) => labelFor(p, k)),
    ]
      .join(' ')
      .toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

type SettingsFilter = { filter: string; setFilter: (value: string) => void }

function SettingsSearch({ filter, setFilter }: SettingsFilter) {
  return (
    <div className="searchField">
      <Search />
      <input
        type="search"
        aria-label="Search settings"
        placeholder="Find a setting…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
    </div>
  )
}

export function SettingsNav({
  back,
  close,
  filter,
  setFilter,
}: SettingsFilter & { back: string; close: () => void }) {
  const { part, session } = useApp()
  const nav = useRef<HTMLElement>(null)
  const list = matchingPanels(filter)
  useEffect(() => {
    const current = nav.current!
    if (filter) current.scrollTop = 0
    else current.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [part, filter])
  return (
    <>
      <div className="brandRow">
        <a href={back} className="returnLink" onClick={close}>
          <ArrowLeft /> Main navigation
        </a>
        <button className="mobile icon" aria-label="Close navigation" onClick={close}>
          <X />
        </button>
      </div>
      <SettingsSearch filter={filter} setFilter={setFilter} />
      <nav ref={nav} aria-label="Control panel">
        <a href="#control" aria-current={!part ? 'page' : undefined} onClick={close}>
          All settings
        </a>
        {groups.map((name, i) => {
          const entries = list.filter((p) => p.group === name)
          if (!entries.length) return null
          const Icon = groupIcons[i]
          return (
            <div key={name}>
              <small>
                <Icon />
                {name}
              </small>
              {entries.map((p) => (
                <a
                  key={p.id}
                  href={'#control/' + p.id}
                  aria-current={part === p.id ? 'page' : undefined}
                  onClick={close}
                >
                  {sidebarTitle(p)}
                  {session.mode === 'live' && !session.apis?.includes(p.api) ? (
                    <span className="muted">Unavailable</span>
                  ) : (
                    !writeScreens.has(p.id) && !p.edit.length && <ReadOnlyLock />
                  )}
                </a>
              ))}
            </div>
          )
        })}
        {!list.length && <p role="status">No settings found</p>}
      </nav>
    </>
  )
}

const relatedPages = [
  ['System information', 'system'],
  ['Shared folders', 'shares'],
  ['Network interfaces', 'network'],
]
function PanelIndex({ group, search }: { group?: string; search?: SettingsFilter }) {
  const [local, setLocal] = useState('')
  const { filter, setFilter } = search ?? { filter: local, setFilter: setLocal }
  const { session } = useApp()
  const list = matchingPanels(filter, group)
  return (
    <div className={group ? 'cpIndex groupIndex' : 'cpIndex'}>
      <div className="toolbar">
        <SettingsSearch filter={filter} setFilter={setFilter} />
        {group && <AdminLink id={group.toLowerCase()} label="DSM Control Panel" />}
      </div>
      <div className="panels">
        {groups.map((name, i) => {
          const entries = list.filter((p) => p.group === name)
          if (!entries.length) return null
          const Icon = groupIcons[i]
          return (
            <section className="section" key={name}>
              {group ? (
                <h2 className="srOnly">{name} settings</h2>
              ) : (
                <>
                  <h2>
                    <Icon aria-hidden />
                    {name}
                  </h2>
                  {groupAbout[name] && <p className="groupLede">{groupAbout[name]}</p>}
                </>
              )}
              {entries.map((p) => (
                <a key={p.id} href={'#control/' + p.id}>
                  <span>
                    {p.title}
                    {group && about[p.id] && <small>{about[p.id]}</small>}
                  </span>
                  {session.mode === 'live' && !session.apis?.includes(p.api) ? (
                    <small>Unavailable</small>
                  ) : (
                    !writeScreens.has(p.id) && !p.edit.length && <ReadOnlyLock />
                  )}
                  <ChevronRight aria-hidden />
                </a>
              ))}
            </section>
          )
        })}
        {!group && !filter.trim() && (
          <section className="section">
            <h2>
              <PanelsTopLeft aria-hidden />
              Related pages
            </h2>
            <p className="groupLede">Pages that manage the NAS outside these settings.</p>
            {relatedPages.map(([title, key]) => (
              <a key={key} href={'#' + key}>
                <span>{title}</span>
                <ChevronRight aria-hidden />
              </a>
            ))}
          </section>
        )}
      </div>
      {!list.length && (
        <EmptyState
          icon={Search}
          title="No settings found"
          detail={'Nothing matches “' + filter.trim() + '”. Try a shorter or different word.'}
        />
      )}
    </div>
  )
}
export function ControlPanel({ search, opener }: { search: SettingsFilter; opener?: ReactNode }) {
  const { part } = useApp()
  const current = panels.find((p) => p.id === part)
  return current ? (
    <SettingsPanel key={part} panel={current} opener={opener} />
  ) : (
    <PanelIndex search={search} />
  )
}
function Members({ name, close }: { name: string; close: () => void }) {
  const { run, data, session } = useApp()
  const group = canonicalAccount(name)
  const { data: values, error, refetch } = useDetail('members', name, false)
  const members = Array.isArray(values?.users)
    ? new Set(values.users.map((m: any) => canonicalAccount(String(m.name ?? m))))
    : null
  return (
    <Dialog title={name + ' · Members'} close={close} wide>
      {!values || error ? (
        <ErrorBox error={error?.message} retry={() => void refetch()} />
      ) : members ? (
        <>
          {(data.users ?? []).map((u) => {
            const member = members.has(canonicalAccount(u.name))
            const ownAdmin = member && group === 'administrators' && sameAccount(u.name, session.user)
            return (
              <div key={u.name} className="row">
                <UserRound />
                <div className="rowTitle">
                  <b>{u.name}</b>
                  <small>{u.description}</small>
                </div>
                {member && <Status value="Member" />}
                {group !== 'users' && !ownAdmin && (
                  <Action
                    label={member ? 'Remove' : 'Add'}
                    danger={member}
                    title={
                      member
                        ? 'Remove ' + u.name + ' from ' + name + '?'
                        : 'Add ' + u.name + ' to ' + name + '?'
                    }
                    act={async () => run('membership', { user: u.name, group: name, member: !member })}
                  />
                )}
              </div>
            )
          })}
        </>
      ) : (
        <Fields values={values} />
      )}
    </Dialog>
  )
}
function Create({ type, close }: { type: string; close: () => void }) {
  const { run, notice, session, data } = useApp()
  const [busy, set] = useState(false),
    [error, fail] = useState(''),
    [bin, toggle] = useState(true),
    [binAdminOnly, setAdminOnly] = useState(true),
    [hidden, setHidden] = useState(false),
    [hideUnreadable, setHideUnreadable] = useState(false),
    [selectedVolume, setVolume] = useState('')
  const volumes = (data.storage?.volumes || []).filter((v) => v.path)
  const volume = selectedVolume || volumes[0]?.path
  const validVolume = volumes.some((v) => v.path === volume)
  const share = type === 'Share',
    user = type === 'User'
  const title = share ? 'shared folder' : type.toLowerCase()
  return (
    <Dialog title={'Create ' + title} close={() => !busy && close()}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || (share && !validVolume)) return
          set(true)
          fail('')
          try {
            await run('create' + type, {
              ...Object.fromEntries(new FormData(e.currentTarget)),
              ...(share && { bin, binAdminOnly: bin && binAdminOnly, hidden, hideUnreadable, volume }),
            })
            close()
            notice('Created ' + title)
          } catch (e) {
            fail((e as Error).message)
          } finally {
            set(false)
          }
        }}
      >
        <label>
          Name
          <input name="name" required pattern="[^\/]+" maxLength={64} autoFocus />
        </label>
        <label>
          Description
          <input name="description" />
        </label>
        {share && (
          <>
            <div className="shareLocation">
              <b>Location</b>
              {!data.storage ? (
                <Wait forKey="storage">{null}</Wait>
              ) : volumes.length ? (
                <Choice
                  label="Volume"
                  value={volume}
                  change={setVolume}
                  options={volumes.map((v) => [
                    v.path!,
                    [v.name, v.fs?.replace(/^btrfs$/i, 'Btrfs')].filter(Boolean).join(' · '),
                  ])}
                />
              ) : (
                <small>No volume is available for a shared folder.</small>
              )}
            </div>
            <div className="shareOptions">
              <div className="setting">
                <div>
                  <b>Hide in network browsing</b>
                  <small>Users can still connect by entering the folder path.</small>
                </div>
                <Switch label="Hide in network browsing" checked={hidden} change={setHidden} />
              </div>
              <div className="setting">
                <b>Hide files and subfolders from users without permission</b>
                <Switch
                  label="Hide files and subfolders from users without permission"
                  checked={hideUnreadable}
                  change={setHideUnreadable}
                />
              </div>
              <div className="setting">
                <b>Enable recycle bin</b>
                <Switch label="Recycle bin" checked={bin} change={toggle} />
              </div>
              {bin && (
                <div className="setting binOption">
                  <div>
                    <b>Restrict recycle bin to administrators</b>
                    {session.mode === 'live' && (
                      <small>
                        Set an emptying schedule in <AdminLink id="tasks" label="DSM Task Scheduler" inline />
                        .
                      </small>
                    )}
                  </div>
                  <Switch
                    label="Restrict recycle bin to administrators"
                    checked={binAdminOnly}
                    change={setAdminOnly}
                  />
                </div>
              )}
            </div>
          </>
        )}
        {user && (
          <>
            <label>
              Email
              <input type="email" name="email" />
            </label>
            <label>
              Password
              <input type="password" autoComplete="new-password" name="password" required />
            </label>
          </>
        )}
        {error && (
          <div className="formError" role="alert">
            {error}
          </div>
        )}
        {session.mode === 'demo' && <small>This change only affects the demo session.</small>}
        <footer>
          <button type="button" className="btn" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button disabled={busy || (share && !validVolume)} className="btn primary">
            {busy ? 'Creating…' : 'Create ' + title}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
type ManagedKind = Exclude<ListKind, 'files' | 'packages'>
type ManagedItem =
  Data['logs'][number] | ({ name: string } & Partial<Data['users'][number] & Data['shares'][number]>)

function ListView({ kind }: { kind: ManagedKind }) {
  const { data, run, session } = useApp()
  const [filter, set] = useState(''),
    [create, open] = useState(''),
    [detail, show] = useState<[AdminArea | 'members', string]>()
  const users = kind === 'users' || kind === 'groups',
    shares = kind === 'shares',
    logs = kind === 'logs'
  const type = shares ? 'Share' : kind === 'groups' ? 'Group' : 'User'
  const { rows, controls, visible, resetKey } = useList<ManagedItem>(kind, data[kind], filter)
  return (
    <>
      <div className="toolbar">
        <div className="searchField">
          <Search />
          <input
            value={filter}
            aria-label="Filter"
            onChange={(e) => set(e.target.value)}
            placeholder={'Search ' + (logs ? 'activity' : kind) + '…'}
          />
        </div>
        <div className="inline">
          {controls}
          {(users || shares) && (
            <button className="btn primary" onClick={() => open(type)}>
              <Plus />
              Create {shares ? 'folder' : type.toLowerCase()}
            </button>
          )}
          {logs ? <DSMlink app="SYNO.SDS.LogCenter.Instance" /> : <AdminLink id={kind} />}
        </div>
      </div>
      <Wait forKey={kind}>
        {!rows.length && <div className="empty">No entries found</div>}
        <Rows rows={rows} resetKey={resetKey} label={logs ? 'Activity' : nice(kind)}>
          {({ original: r, id }) => {
            if ('message' in r) return <ActivityRow key={id} entry={r} visible={visible} />
            const Icon = shares ? Folder : kind === 'users' ? UserRound : Users
            const actions: RowAction[] = [{ label: 'Edit', run: () => show([kind as AdminArea, r.name]) }]
            if (kind === 'groups') actions.push({ label: 'Members', run: () => show(['members', r.name]) })
            if (shares)
              actions.push(
                { label: 'Permissions', run: () => show(['permissions', r.name]) },
                { label: 'Snapshots', run: () => go('protection', 'snapshots/' + r.name) },
              )
            const toggle = r.disabled ? 'Enable' : 'Disable'
            return (
              <div key={r.name} className="row adminItem">
                <span className="nasIcon">
                  <Icon className={shares ? 'folderIcon' : ''} />
                </span>
                <div className="rowTitle">
                  {shares ? (
                    <button className="textLink" onClick={() => go('files', '/' + r.name)}>
                      {r.name}
                    </button>
                  ) : (
                    <b>{r.name}</b>
                  )}
                  <small>
                    {(['description', 'email', 'volume', 'used'] as const)
                      .filter((id) => r[id] !== undefined && visible(id))
                      .map((id) => (id === 'used' ? bytes(r.used!) : r[id]))
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <div className="inline">
                  {kind === 'users' && visible('status') && (
                    <Status value={r.disabled ? 'Disabled' : 'Active'} />
                  )}
                  {kind === 'users' && !sameAccount(r.name, session.user) ? (
                    <Action
                      label={toggle}
                      title={toggle + ' ' + r.name + '?'}
                      danger={!r.disabled}
                      act={() => run('account', { name: r.name, disabled: !r.disabled })}
                      trigger={(begin) => (
                        <RowActions name={r.name} actions={[...actions, { label: toggle, run: begin }]} />
                      )}
                    />
                  ) : (
                    <RowActions name={r.name} actions={actions} />
                  )}
                </div>
              </div>
            )
          }}
        </Rows>
      </Wait>
      {create && <Create type={create} close={() => open('')} />}
      {detail &&
        (detail[0] === 'members' ? (
          <Members name={detail[1]} close={() => show(undefined)} />
        ) : (
          <AccessDialog initial={detail[0]} name={detail[1]} close={() => show(undefined)} />
        ))}
    </>
  )
}
export function Management() {
  const { page, part, data, session, run } = useApp()
  const s = data.system,
    st = data.storage
  if (page === 'security') return <PanelIndex group="Security" />
  if (page === 'network')
    return (
      <div className="stack">
        <article className="card">
          <CardHead title="Network interfaces" />
          <Wait forKey="interfaces">
            {data.interfaces?.map((n, i) => (
              <div className="row" key={i}>
                <Network />
                <div className="rowTitle">
                  <b>{n.name}</b>
                  <small>{[n.ip, n.mac, n.speed].filter(Boolean).join(' · ')}</small>
                </div>
                <Status value={n.status} />
              </div>
            ))}
          </Wait>
        </article>
        <article className="card">
          <CardHead title="Network settings" />
          <PanelIndex group="Network" />
        </article>
      </div>
    )
  if (page === 'system')
    return (
      <div className="stack">
        <div className="dashboard">
          <HealthCard />
          <article className="card panel">
            <CardHead title="Hardware" />
            <Fields
              values={{
                processor: s?.cpu,
                memory: s?.ram ? bytes(s.ram) : null,
                drives: st?.drives.length,
                volumes: st?.volumes.length,
              }}
            />
          </article>
        </div>
        {isAdmin(session) && (
          <article className="card">
            <div className="toolbar">
              <h2>System controls</h2>
              <DSMlink />
            </div>
            <div className="topLinks">
              {['power', 'powerSchedule', 'sleep', 'fan', 'alarm', 'tasks', 'updates', 'clock'].map((id) => (
                <button className="btn" key={id} onClick={() => go('control', id)}>
                  {panels.find((p) => p.id === id)?.title}
                </button>
              ))}
            </div>
            {session.mode === 'live' && (
              <footer>
                {['reboot', 'shutdown'].map((action) => (
                  <Action
                    key={action}
                    danger
                    label={action === 'reboot' ? 'Restart' : 'Shut down'}
                    title={nice(action) + ' ' + s?.name + '?'}
                    act={() => run('power', { action })}
                  >
                    <p>This disconnects all users. Make sure file transfers have finished.</p>
                  </Action>
                ))}
              </footer>
            )}
          </article>
        )}
      </div>
    )
  const kind =
    page === 'activity' ? 'logs' : page === 'users' && part === 'groups' ? 'groups' : (page as ManagedKind)
  const list = <ListView key={kind} kind={kind} />
  return (
    <section className="listTool">
      {page === 'users' ? (
        <AccountTabs value={kind} change={(v) => go('users', v)}>
          {list}
        </AccountTabs>
      ) : (
        list
      )}
    </section>
  )
}
