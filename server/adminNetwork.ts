import { lookup } from 'node:dns/promises'
import { isIPv4 } from 'node:net'
import { DSM } from './dsm.ts'
import {
  bool,
  check,
  confirm,
  field,
  integer,
  list,
  one,
  text,
  type RecordData,
  type Screen,
} from './access.ts'

const ethernet = 'SYNO.Core.Network.Ethernet'
const bond = 'SYNO.Core.Network.Bond'
const ovs = 'SYNO.Core.Network.OVS'
const modes = ['active-backup', 'balance-alb', '802.3ad', 'balance-xor']
const ovsModes = ['ovs-active-backup', 'balance-slb', 'balance-tcp']

function getMembers(r: RecordData): string[] {
  return Array.isArray(r.slaves) ? r.slaves.map((m) => text(m?.ifname ?? m)).sort() : []
}
const addressValue = (ip: string) => ip.split('.').reduce((n, x) => n * 256 + Number(x), 0)
function maskValue(value: string) {
  const mask = isIPv4(value) ? addressValue(value) : 0
  return Number.isInteger(Math.log2(2 ** 32 - mask)) ? mask : 0
}
function ip(v: unknown, optional = false) {
  if (optional && v === '') return ''
  check(typeof v === 'string' && isIPv4(v), 'Use IPv4 addresses in dotted decimal form.')
  return v
}

function config(d: RecordData, all: RecordData[], original?: RecordData) {
  const base: RecordData = {
    use_dhcp: bool(d.dhcp),
    enable_vlan: bool(d.tagged),
    mtu: integer(d.mtu, 1280, 9000),
    is_default_gateway: false,
  }
  if (base.enable_vlan) base.vlan_id = integer(d.vlan, 1, 4094)
  if (!base.use_dhcp) {
    base.ip = ip(d.address)
    base.mask = ip(d.mask)
    base.gateway = ip(d.gateway, true)
    base.dns = ip(d.dns, true)
    const mask = maskValue(base.mask)
    const block = 2 ** 32 - mask
    check(mask > 0 && block >= 4, 'Check the subnet mask.')
    const gateway = addressValue(base.gateway)
    const address = addressValue(base.ip)
    check(
      address % block !== 0 && address % block !== block - 1 && address < 224 * 2 ** 24,
      'Choose a usable host address.',
    )
    check(
      !gateway || ((gateway & mask) === (address & mask) && address !== gateway),
      'The gateway must be a separate address on the same network.',
    )
    for (const r of all) {
      if (!isIPv4(r.ip) || r.ifname === original?.ifname) continue
      const other = addressValue(r.ip)
      check(other !== address, 'This address is already assigned to another interface.')
      if (r.is_default_gateway) {
        const primaryMask = maskValue(r.mask)
        check(primaryMask, 'DSM did not provide a valid management subnet mask. Change this address in DSM.')
        // The shorter prefix catches both a subnet inside the management LAN
        // and a proposed supernet that would contain the management LAN.
        const common = Math.min(primaryMask, mask)
        check(
          (other & common) !== (address & common),
          'This subnet overlaps the management connection. Use DSM.',
        )
      }
    }
  }
  return base
}

async function read(c: DSM, api: string) {
  const value = await c.call(api, 'list', {}, 2)
  return list(Array.isArray(value) ? value : (value.interfaces ?? value.bonds ?? value.ethernets))
}
function matches(r: RecordData, cfg: RecordData) {
  return (
    r.use_dhcp === cfg.use_dhcp &&
    r.enable_vlan === cfg.enable_vlan &&
    (!cfg.enable_vlan || Number(r.vlan_id) === cfg.vlan_id) &&
    Number(r.mtu_config ?? r.mtu) === cfg.mtu &&
    (cfg.use_dhcp ||
      (r.ip === cfg.ip && r.mask === cfg.mask && text(r.gateway) === cfg.gateway && text(r.dns) === cfg.dns))
  )
}

export async function adapters(c: DSM, isBond: boolean): Promise<Screen> {
  const api = isBond ? bond : ethernet
  check(!isBond || c.info[bond], 'Link aggregation is unavailable on this DSM installation.')
  const [ports, bonds, virtual] = await Promise.all([
    read(c, ethernet),
    c.info[bond] ? read(c, bond) : Promise.resolve([]),
    c.info[ovs] ? c.call(ovs, 'get', {}, 1) : Promise.resolve({ enable_ovs: false }),
  ])
  const source = isBond ? bonds : ports
  const activeModes = virtual.enable_ovs ? ovsModes : modes
  const all = [...ports, ...bonds]
  const hostname = new URL(c.base).hostname
  const addresses = isIPv4(hostname)
    ? [hostname]
    : await lookup(hostname, { family: 4, all: true })
        .then((a) => a.map((x) => x.address))
        .catch(() => [])
  // Never change a management interface or its member ports. A proxy, NAT,
  // ambiguous DNS or a high-availability deployment needs DSM's connection checks.
  const primary = all.filter((r) => r.is_default_gateway === true)
  const canChange =
    addresses.length === 1 &&
    primary.length === 1 &&
    primary[0].ip === addresses[0] &&
    !all.some((r) => r.enable_ha_ip || r.is_main_ha_ip || r.nat === true)
  const used = new Set(bonds.flatMap(getMembers))
  const eligible = (r: RecordData) =>
    canChange &&
    r.is_default_gateway === false &&
    !used.has(r.ifname) &&
    !addresses.includes(r.ip) &&
    /^(?:ovs_)?(?:eth|bond)\d+$/.test(r.ifname) &&
    typeof r.use_dhcp === 'boolean' &&
    typeof r.enable_vlan === 'boolean' &&
    r.type !== 'wan'
  const candidates = ports.filter(eligible).map((r) => r.ifname)
  const rows = source.map((r) => ({
    name: text(r.ifname),
    address: text(r.ip),
    mask: text(r.mask),
    gateway: text(r.gateway),
    dns: text(r.dns),
    dhcp: r.use_dhcp === true,
    primary: r.is_default_gateway === true,
    tagged: r.enable_vlan === true,
    vlan: r.enable_vlan ? text(r.vlan_id) : '',
    mtu: text(r.mtu_config ?? r.mtu),
    status: text(r.status),
    mode: text(r.mode),
    members: getMembers(r).join(', '),
    ovs: !!virtual.enable_ovs,
    readOnly: !eligible(r) || (isBond && !activeModes.includes(r.mode)),
  }))
  const newEntry =
    isBond && candidates.length >= 2
      ? {
          members: '',
          available: candidates.join(','),
          mode: activeModes[0],
          ovs: !!virtual.enable_ovs,
          dhcp: true,
          tagged: false,
          vlan: '',
          mtu: '1500',
          address: '',
          mask: '255.255.255.0',
          gateway: '',
          dns: '',
        }
      : undefined
  return {
    rows,
    newEntry,
    source: { rows, candidates, canChange },
    message: !canChange
      ? 'DSUI could not isolate the management connection. Change network settings in DSM.'
      : 'The management interface stays read only. Changing a secondary interface interrupts its connections.' +
        (isBond && !newEntry ? ' A new bond needs two unused secondary ports.' : ''),
    async action(verb, i, d) {
      const current = source[i]
      check(canChange && (verb === 'create' || eligible(current)), 'Use DSM for this connection.')
      if (verb === 'create') {
        check(isBond && newEntry)
        const slaves = field(d.members, 'interfaces')
          .split(',')
          .map((s) => s.trim())
          .sort()
        check(
          slaves.length >= 2 &&
            new Set(slaves).size === slaves.length &&
            slaves.every((s) => candidates.includes(s)),
          'Select at least two available interfaces.',
        )
        const ipconfig = config(
          d,
          all.filter((r) => !slaves.includes(r.ifname)),
        )
        const mode = one(d.mode, activeModes)
        await c.call(bond, 'create_check', { ipconfig, slaves }, 1)
        await c.call(bond, 'create', { ipconfig, mode, slaves }, 1)
        confirm(
          (await read(c, bond)).some(
            (r) => getMembers(r).join(',') === slaves.join(',') && r.mode === mode && matches(r, ipconfig),
          ),
        )
        return
      }
      const ifname = current.ifname
      if (verb === 'remove') {
        check(isBond)
        await c.call(bond, 'delete_check', { ifname }, 1)
        await c.call(bond, 'delete', { ifname }, 1)
        confirm(!(await read(c, bond)).some((r) => r.ifname === ifname))
        return
      }
      const params = config(d, all, current)
      const modeChanged = isBond && d.mode !== current.mode
      const addressChanged = !matches(current, params)
      check(!modeChanged || !addressChanged, 'Change bond mode and IP settings separately.')
      check(modeChanged || addressChanged, 'No interface settings changed.')
      const update = modeChanged
        ? { ifname, mode: one(d.mode, activeModes) }
        : { ifname, ...params, enable_ha_ip: false }
      await c.call(api, 'set', { configs: [update] }, 1)
      const after = (await read(c, api)).find((r) => r.ifname === ifname)
      confirm(after && (modeChanged ? after.mode === d.mode : matches(after, params)))
    },
  }
}
