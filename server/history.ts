import { DSM, HttpError } from './dsm.ts'
export function historySeries(data: any, resource: string, keys: string[]) {
  const source = data[resource]
  const count = Math.min(2048, Number(data.data_size))
  if (!source || !Number.isSafeInteger(count) || !Number.isFinite(+data.time) || !(+data.interval > 0))
    return []
  const arrays = keys.map((key) => source[key]).filter(Array.isArray)
  if (!arrays.length) return []
  return Array.from({ length: count }, (_, i) => ({
    time: (Number(data.time) - data.interval * (count - 1 - i)) * 1000,
    value: arrays.reduce((sum, col) => sum + Number(col[col.length - count + i]), 0),
  })).filter((p) => Number.isFinite(p.value) && p.value >= 0)
}
export async function resourceHistory(c: DSM, range: string) {
  if (!['week', 'month', 'half_year', 'year'].includes(range))
    throw new HttpError(400, 'Select a history period.')
  const load = (resource: string) =>
    c.call(
      'SYNO.Core.System.Utilization',
      'get',
      { type: 'history', time_range: range, resource: [resource] },
      1,
    )
  try {
    const cpu = await load('cpu')
    const memory = await load('memory')
    return {
      cpu: historySeries(cpu, 'cpu', ['user_load', 'other_load', 'system_load']),
      ram: historySeries(memory, 'memory', ['real_usage', 'usage']),
    }
  } catch (e) {
    if (e instanceof HttpError && e.message.includes('code 1008'))
      throw new HttpError(
        409,
        'Recording is disabled. Enable usage history in DSM Resource Monitor to collect past readings.',
      )
    throw e
  }
}
