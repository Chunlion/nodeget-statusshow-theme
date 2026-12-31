import type { LatencyType, TaskQueryResult } from '../types'

export const CARRIERS = ['联通', '电信', '移动'] as const

export const CARRIER_TCP_CITY = '上海'
export const CARRIER_TCP_WINDOW_MS = 20 * 60_000
export const CARRIER_CHART_WIDTH = 120
export const CARRIER_CHART_HEIGHT = 10
export const CARRIER_BAR_WIDTH = 4
export interface CarrierTcpSample {
  t: number
  value: number | null
}
export type CarrierTcpSeries = Record<typeof CARRIERS[number], CarrierTcpSample[]>

export function buildCarrierTcpSeries(rows: TaskQueryResult[], windowEnd: number) {
  const nodes = new Map<string, CarrierTcpSeries>()
  for (const row of rows) {
    const carrier = CARRIERS.find(c => row.cron_source === `tcping-${CARRIER_TCP_CITY}${c}`)
    if (!carrier) continue
    const t = normalizeTs(row.timestamp)
    if (!Number.isFinite(t) || t < windowEnd - CARRIER_TCP_WINDOW_MS || t > windowEnd) continue
    const raw = row.task_event_result?.tcp_ping
    const value = row.success === true && typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : null
    let series = nodes.get(row.uuid)
    if (!series) nodes.set(row.uuid, series = { 电信: [], 联通: [], 移动: [] })
    series[carrier].push({ t, value })
  }
  for (const series of nodes.values()) {
    for (const carrier of CARRIERS) series[carrier] = series[carrier].sort((a, b) => a.t - b.t).slice(-20)
  }
  return nodes
}

export function formatCarrierLatency(value: number | null | undefined) {
  return value == null ? '—' : `${Math.round(value)} ms`
}

export function carrierTcpBars(samples: CarrierTcpSample[], windowEnd: number, peak: number) {
  const start = windowEnd - CARRIER_TCP_WINDOW_MS
  return samples.flatMap(({ t, value }) => value === null ? [] : [{
    t,
    value,
    x: (t - start) / CARRIER_TCP_WINDOW_MS * (CARRIER_CHART_WIDTH - CARRIER_BAR_WIDTH),
    height: 1 + value / Math.max(peak, 1) * (CARRIER_CHART_HEIGHT - 1),
  }])
}

const COLORS = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#14b8a6',
]

export function latencyColor(name: string) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return COLORS[h % COLORS.length]
}

function normalizeTs(ts: number) {
  return ts < 1_000_000_000_000 ? ts * 1000 : ts
}

function pickValue(row: TaskQueryResult, type: LatencyType): number | null {
  const v = row.task_event_result?.[type]
  return row.success === true && typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
}

const TCP_SOURCE_ORDER = ['上海', '北京', '安徽'].flatMap(city =>
  ['电信', '联通', '移动'].map(carrier => `tcping-${city}${carrier}`),
)

function compareTcpSources(a: string, b: string, type: LatencyType) {
  if (type !== 'tcp_ping') return 0
  const rank = (name: string) => {
    const index = TCP_SOURCE_ORDER.indexOf(name)
    return index < 0 ? TCP_SOURCE_ORDER.length : index
  }
  return rank(a) - rank(b)
}

function seriesNames(rows: TaskQueryResult[], type: LatencyType) {
  const set = new Set<string>()
  for (const r of rows) set.add(r.cron_source || '未知')
  return [...set].sort((a, b) => compareTcpSources(a, b, type) || a.localeCompare(b))
}

interface LatencyObservation {
  t: number
  value: number | null
}

export interface ChartPoint {
  t: number
  observations: ReadonlyMap<string, LatencyObservation>
}

// Match the adjacent values of the rendered series, including carried observations.
export function isIsolatedLatencyPoint(data: readonly ChartPoint[], index: number, name: string) {
  return data[index]?.observations.get(name)?.value != null &&
    data[index - 1]?.observations.get(name)?.value == null &&
    data[index + 1]?.observations.get(name)?.value == null
}

export interface ChartSeries {
  name: string
  color: string
}

export function buildLatencyChart(rows: TaskQueryResult[], type: LatencyType) {
  const names = seriesNames(rows, type)
  // Assign colours by display order so neighbouring routes never collide on one colour.
  const series: ChartSeries[] = names.map((name, i) => ({ name, color: COLORS[i % COLORS.length] }))
  const byTs = new Map<number, Map<string, LatencyObservation>>()

  for (const r of rows) {
    const value = pickValue(r, type)
    // NodeGet reserves false for completed failures; null means the task is running.
    if (value === null && r.success !== false) continue
    const t = normalizeTs(r.timestamp)
    if (!Number.isFinite(t)) continue
    let observations = byTs.get(t)
    if (!observations) byTs.set(t, observations = new Map())
    const name = r.cron_source || '未知'
    // When a route reports both outcomes at one timestamp, keep the failure gap.
    if (observations.get(name)?.value !== null) observations.set(name, { t, value })
  }

  const last = new Map<string, LatencyObservation>()
  const data = [...byTs.entries()].sort(([a], [b]) => a - b).map<ChartPoint>(([t, observations]) => {
    for (const [name, observation] of observations) last.set(name, observation)
    return { t, observations: new Map(last) }
  })
  return { data, series }
}

export interface LatencyStats {
  name: string
  color: string
  avg: number | null
  jitter: number | null
  lossRate: number | null
}

export function computeLatencyStats(rows: TaskQueryResult[], type: LatencyType): LatencyStats[] {
  const stats = seriesNames(rows, type).map<LatencyStats>((name, seriesIndex) => {
    const list = rows.filter(r => (r.cron_source || '未知') === name)
    const vals: number[] = []
    let failures = 0
    for (const r of list) {
      const v = pickValue(r, type)
      if (v != null) vals.push(v)
      else if (r.success === false) failures++
    }

    const color = COLORS[seriesIndex % COLORS.length]
    const completed = vals.length + failures
    const lossRate = completed ? (failures / completed) * 100 : null
    if (!vals.length) return { name, color, avg: null, jitter: null, lossRate }

    const avg = vals.reduce((s, v) => s + v, 0) / vals.length
    const jitter =
      vals.length >= 2
        ? vals.slice(1).reduce((s, v, i) => s + Math.abs(v - vals[i]), 0) / (vals.length - 1)
        : null

    return { name, color, avg, jitter, lossRate }
  })

  return stats.sort((a, b) => {
    const sourceOrder = compareTcpSources(a.name, b.name, type)
    if (sourceOrder) return sourceOrder
    const av = a.avg ?? Infinity
    const bv = b.avg ?? Infinity
    if (av !== bv) return av - bv
    const aj = a.jitter ?? Infinity
    const bj = b.jitter ?? Infinity
    if (aj !== bj) return aj - bj
    return (a.lossRate ?? 101) - (b.lossRate ?? 101)
  })
}

export interface SeriesSample {
  t: number
  value: number | null
}

/** Carry the last real latency value across failures for line rendering only. */
export function carryLastValidSamples(samples: readonly SeriesSample[]): SeriesSample[] {
  let lastValidValue: number | null = null
  return samples.map(sample => {
    if (sample.value != null) lastValidValue = sample.value
    return { t: sample.t, value: sample.value ?? lastValidValue }
  })
}

/**
 * Raw per-route samples for drawing. Unlike buildLatencyChart (which carries the last
 * observation forward so the tooltip can show every route at any hover time), each route
 * only contains its own observation times, so lines are not drawn as staircases.
 * Failed probes are kept as null so the line breaks there.
 */
export function buildLatencySeriesSamples(rows: TaskQueryResult[], type: LatencyType) {
  const byName = new Map<string, Map<number, number | null>>()
  for (const r of rows) {
    const value = pickValue(r, type)
    if (value === null && r.success !== false) continue
    const t = normalizeTs(r.timestamp)
    if (!Number.isFinite(t)) continue
    const name = r.cron_source || '未知'
    let m = byName.get(name)
    if (!m) byName.set(name, (m = new Map()))
    if (m.get(t) !== null) m.set(t, value)
  }
  const out = new Map<string, SeriesSample[]>()
  for (const name of seriesNames(rows, type)) {
    const m = byName.get(name) ?? new Map<number, number | null>()
    out.set(name, [...m.entries()].sort(([a], [b]) => a - b).map(([t, value]) => ({ t, value })))
  }
  return out
}

/** Centered rolling median (window 5) that never crosses a failure gap. */
export function smoothSeriesSamples(samples: readonly SeriesSample[], radius = 2): SeriesSample[] {
  return samples.map((sample, i) => {
    if (sample.value == null) return { t: sample.t, value: null }
    const vals: number[] = []
    for (let j = i; j >= Math.max(0, i - radius); j--) {
      const v = samples[j].value
      if (v == null) break
      vals.push(v)
    }
    for (let j = i + 1; j <= Math.min(samples.length - 1, i + radius); j++) {
      const v = samples[j].value
      if (v == null) break
      vals.push(v)
    }
    vals.sort((a, b) => a - b)
    return { t: sample.t, value: vals[Math.floor(vals.length / 2)] }
  })
}

export function isIsolatedSample(samples: readonly SeriesSample[], index: number) {
  return samples[index]?.value != null &&
    (samples[index - 1]?.value ?? null) == null &&
    (samples[index + 1]?.value ?? null) == null
}

/** Round an axis maximum up to a clean step (10/20/25/50 × 10^n). */
export function niceAxisMax(max: number) {
  if (!Number.isFinite(max) || max <= 0) return 50
  const target = max * 1.08
  const pow = 10 ** Math.floor(Math.log10(target))
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    if (m * pow >= target) return m * pow
  }
  return 10 * pow
}
