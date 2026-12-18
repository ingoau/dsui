export type Value = string | number | boolean
export type Panel = {
  id: string
  title: string
  group: string
  api: string
  method: 'get' | 'list'
  version?: number
  sample: Record<string, Value>
  edit: string[]
}
const panel = (
  id: string,
  title: string,
  group: string,
  api: string,
  sample: Record<string, Value>,
  edit = '',
  version?: number,
): Panel => ({
  id,
  title,
  group,
  api: 'SYNO.Core.' + api.replace(/\[\]$/, ''),
  sample,
  method: api.endsWith('[]') ? 'list' : 'get',
  version,
  edit: edit.split(' ').filter(Boolean),
})
const files = 'File services',
  access = 'Users & access',
  net = 'Network',
  sec = 'Security',
  hardware = 'Hardware & power',
  sys = 'System',
  notify = 'Notifications',
  apps = 'Applications'
export const panels = [
  panel(
    'smb',
    'SMB',
    files,
    'FileServ.SMB',
    {
      enable_samba: true,
      workgroup: 'WORKGROUP',
      smb_min_protocol: 1,
      smb_max_protocol: 3,
      enable_access_based_share_enum: false,
      enable_op_lock: true,
      enable_smb2_leases: true,
      enable_enhance_log: false,
    },
    'enable_samba workgroup smb_min_protocol smb_max_protocol enable_access_based_share_enum enable_op_lock enable_smb2_leases enable_enhance_log',
    3,
  ),
  panel(
    'afp',
    'AFP',
    files,
    'FileServ.AFP',
    { enable_afp: false, enable_disconnect_quick: false },
    'enable_afp enable_disconnect_quick',
  ),
  panel(
    'nfs',
    'NFS',
    files,
    'FileServ.NFS',
    { enable_nfs: true, enable_nfs_v4: true, nfs_v4_domain: 'localdomain' },
    'enable_nfs enable_nfs_v4 nfs_v4_domain',
  ),
  panel(
    'ftp',
    'FTP & FTPS',
    files,
    'FileServ.FTP',
    {
      enable_ftp: false,
      enable_ftps: false,
      portnum: 21,
      timeout: 300,
      max_conn_per_ip: 5,
      enable_ascii: true,
    },
    'enable_ftp enable_ftps portnum timeout max_conn_per_ip enable_ascii',
  ),
  panel('sftp', 'SFTP', files, 'FileServ.FTP.SFTP', { enable: false, portnum: 22 }, 'enable portnum'),
  panel(
    'bonjour',
    'Bonjour & Time Machine',
    files,
    'FileServ.ServiceDiscovery',
    { enable_smb_time_machine: true, enable_afp_time_machine: false },
    'enable_smb_time_machine enable_afp_time_machine',
  ),
  panel(
    'ws',
    'WS-Discovery',
    files,
    'FileServ.ServiceDiscovery.WSTransfer',
    { enable_wstransfer: true },
    'enable_wstransfer',
  ),
  panel('rsync', 'rsync accounts', files, 'FileServ.Rsync.Account[]', { accounts: 'backup' }),
  panel(
    'reflink',
    'Fast file clone',
    files,
    'FileServ.ReflinkCopy',
    { reflink_copy_enable: true },
    'reflink_copy_enable',
  ),
  panel(
    'home',
    'User home service',
    access,
    'User.Home',
    { enable: true, location: '/volume1', enable_recycle_bin: true },
    'enable enable_recycle_bin',
  ),
  panel(
    'policy',
    'Password policy',
    access,
    'User.PasswordPolicy',
    { enable_reset_passwd_by_email: false, password_must_change: true },
    'enable_reset_passwd_by_email password_must_change',
  ),
  panel(
    'expiry',
    'Password expiration',
    access,
    'User.PasswordExpiry',
    { password_expire_enable: false, enable_login_prompt: true, enable_mail_notification: false },
    'password_expire_enable enable_login_prompt enable_mail_notification',
  ),
  panel('domain', 'Domain & LDAP', access, 'Directory.Domain.Conf', { domain: 'Not joined' }),
  panel('sso', 'Single sign-on', access, 'Directory.SSO.Setting', { enabled: false }),
  panel('privileges', 'Application privileges', access, 'AppPriv.App[]', {
    apps: 'File Station, Synology Drive',
  }),
  panel(
    'lan',
    'General & DNS',
    net,
    'Network',
    {
      server_name: 'DiskStation',
      gateway: '192.168.1.1',
      dns_manual: false,
      dns_primary: '192.168.1.1',
      dns_secondary: '',
      enable_ip_conflict_detect: true,
      ipv4_first: false,
    },
    'server_name dns_manual dns_primary dns_secondary enable_ip_conflict_detect ipv4_first',
  ),
  panel(
    'proxy',
    'Proxy server',
    net,
    'Network.Proxy',
    { enable: false, http_host: '', http_port: '8080', https_host: '', https_port: '8080' },
    'enable http_host http_port https_host https_port',
  ),
  panel(
    'quick',
    'QuickConnect',
    net,
    'QuickConnect',
    { enabled: true, server_alias: 'diskstation', region: 'AU' },
    'enabled',
    2,
  ),
  panel('upnp', 'Router port forwarding', net, 'QuickConnect.Upnp', { enabled: false }, 'enabled', 1),
  panel('ddns', 'Dynamic DNS', net, 'DDNS.Record[]', { records: 'No providers configured' }),
  panel(
    'web',
    'Login portal & DSM ports',
    net,
    'Web.DSM',
    {
      http_port: 5000,
      https_port: 5001,
      enable_https_redirect: true,
      enable_hsts: false,
      enable_ssdp: true,
      enable_avahi: true,
    },
    'http_port https_port enable_https_redirect enable_hsts enable_ssdp enable_avahi',
  ),
  panel('reverse', 'Reverse proxy', net, 'AppPortal.ReverseProxy[]', { rules: 'None' }),
  panel(
    'firewall',
    'Firewall',
    sec,
    'Security.Firewall',
    { enable_firewall: true, profile_name: 'Default' },
    'enable_firewall',
    1,
  ),
  panel(
    'block',
    'Auto block',
    sec,
    'Security.AutoBlock',
    { enable: true, attempts: 10, within_mins: 5, enable_expire: true, expire_day: 7 },
    'enable attempts within_mins enable_expire expire_day',
    1,
  ),
  panel(
    'protect',
    'Account protection',
    sec,
    'SmartBlock',
    {
      enabled: true,
      trust_try: 10,
      trust_minute: 5,
      trust_lock: 30,
      untrust_try: 5,
      untrust_minute: 5,
      untrust_lock: 30,
    },
    'enabled trust_try trust_minute trust_lock untrust_try untrust_minute untrust_lock',
  ),
  panel(
    'session',
    'Session security',
    sec,
    'Security.DSM',
    { timeout: 15, enable_csrf_protection: true, restart_clean_session: true, skip_ip_checking: false },
    'timeout enable_csrf_protection restart_clean_session skip_ip_checking',
  ),
  panel('cert', 'Certificates', sec, 'Certificate.CRT[]', { issuer: "Let's Encrypt", name: 'DiskStation' }),
  panel('tls', 'TLS & SSL profiles', sec, 'Web.Security.TLSProfile', { profile: 'Modern compatibility' }),
  panel(
    'terminal',
    'Terminal & SSH',
    sec,
    'Terminal',
    { enable_ssh: false, ssh_port: 22, enable_telnet: false, forbid_console: false },
    'enable_ssh ssh_port enable_telnet forbid_console',
    3,
  ),
  panel(
    'fan',
    'Fan speed',
    hardware,
    'Hardware.FanSpeed',
    { dual_fan_speed: 'quietfan' },
    'dual_fan_speed',
  ),
  panel(
    'power',
    'Power recovery & Wake on LAN',
    hardware,
    'Hardware.PowerRecovery',
    { rc_power_config: true, wol1: false, wol2: false },
    'rc_power_config wol1 wol2',
  ),
  panel(
    'sleep',
    'HDD hibernation',
    hardware,
    'Hardware.Hibernation',
    { internal_hd_idletime: 20, usb_idletime: 20, enable_log: false },
    'internal_hd_idletime usb_idletime enable_log',
  ),
  panel(
    'alarm',
    'Beep control',
    hardware,
    'Hardware.BeepControl',
    { fan_fail: true, volume_or_cache_crash: true, poweron_beep: true },
    'fan_fail volume_or_cache_crash poweron_beep',
  ),
  panel(
    'led',
    'LED brightness',
    hardware,
    'Hardware.Led.Brightness',
    { led_brightness: 3 },
    'led_brightness',
  ),
  panel('ups', 'UPS', hardware, 'ExternalDevice.UPS', { enable_ups: false }),
  panel('usb', 'External drives', hardware, 'ExternalDevice.Storage.USB[]', { devices: 'None connected' }),
  panel('printers', 'Printers', hardware, 'ExternalDevice.Printer[]', { printers: 'None connected' }),
  panel('ram', 'Memory compression', hardware, 'Hardware.ZRAM', { enable_zram: true }, 'enable_zram'),
  panel(
    'clock',
    'Time & regional options',
    sys,
    'Region.NTP',
    {
      timezone: 'Australia/Canberra',
      enable_ntp: 'ntp',
      server: 'pool.ntp.org',
      time_format: '24',
      date_format: 'Y-m-d',
    },
    'timezone server time_format date_format',
    3,
  ),
  panel('ntp', 'NTP server', sys, 'Region.NTP.Server', { enable: false }, 'enable'),
  panel('language', 'Language', sys, 'Region.Language', { language: 'enu' }, 'language'),
  panel(
    'tasks',
    'Task scheduler',
    sys,
    'TaskScheduler[]',
    { daily_backup: 'Every day at 03:00', disk_check: 'Sunday at 01:00' },
    '',
    2,
  ),
  panel('updates', 'Update & restore', sys, 'Upgrade.Setting', { auto_update: 'Security updates only' }),
  panel(
    'email',
    'Email delivery',
    notify,
    'Notification.Mail.Conf',
    {
      enable_mail: true,
      sender_name: 'DiskStation',
      subject_prefix: '[DiskStation]',
      send_welcome_mail: false,
    },
    'enable_mail sender_name subject_prefix send_welcome_mail',
  ),
  panel('push', 'Push service', notify, 'Notification.Push.Conf', { enabled: true }),
  panel('webhooks', 'Webhooks', notify, 'Notification.Push.Webhook.Provider[]', { providers: 'None' }),
  panel('rules', 'Notification rules', notify, 'Notification.Advance.FilterSettings[]', {
    profile: 'Important events',
  }),
  panel('portal', 'Application portal', apps, 'AppPortal[]', { applications: 'Synology Drive, Photos' }),
  panel(
    'pkg',
    'Package Center',
    apps,
    'Package.Setting',
    { enable_autoupdate: false, autoupdateall: false, autoupdateimportant: true },
    'enable_autoupdate autoupdateall autoupdateimportant',
  ),
]
export const options: Record<string, Record<string, string>> = {
  dual_fan_speed: { quietfan: 'Quiet mode', coolfan: 'Cool mode', fullfan: 'Full speed' },
  smb_min_protocol: { 0: 'SMB1', 1: 'SMB2', 2: 'SMB2 with Large MTU', 3: 'SMB3' },
  led_brightness: { 0: 'Off', 1: 'Low', 2: 'Medium', 3: 'High' },
}
options.smb_max_protocol = options.smb_min_protocol
export function validValue(p: Panel, key: string, x: unknown) {
  if (!p.edit.includes(key) || typeof x !== typeof p.sample[key]) return false
  if (options[key] && !Object.hasOwn(options[key], String(x))) return false
  if (typeof x === 'string') return x.length <= 255 && !/[\x00-\x1f]/.test(x)
  if (typeof x === 'number') return Number.isSafeInteger(x) && x >= (/port/.test(key) ? 1 : 0) && x <= 65535
  return typeof x === 'boolean'
}
export function cleanSettings(x: any): any {
  if (Array.isArray(x)) return x.map(cleanSettings)
  if (x && typeof x === 'object')
    return Object.fromEntries(
      Object.entries(x)
        .filter(
          ([k]) =>
            !/password|passwd|token|credential|private|secret|^key$|cookie|^sid$|script|auth_key|api_key|req_header|webhook_url/i.test(
              k,
            ),
        )
        .map(([k, v]) => [k, cleanSettings(v)]),
    )
  return x
}
