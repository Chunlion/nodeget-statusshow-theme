import { CARRIERS, CARRIER_TCP_WINDOW_MS } from './latency'

type Carrier = typeof CARRIERS[number]

const RETENTION_MS = 40 * 60_000
const MAX_NODES = 1024
const MAX_BATCHES = 32 // 40 minutes at ~2 minutes per batch, with headroom.
const MAX_SENT = 10
const ICMP_SEGMENTS = 10
const ICMP_INTERVAL_MS = CARRIER_TCP_WINDOW_MS / ICMP_SEGMENTS
const MAX_FEED_BYTES = 2 * 1024 * 1024

interface PacketCounts {
  sent: number
  received: number
}

interface Batch extends PacketCounts {
  t: number
}

export type IcmpSeries = Partial<Record<Carrier, readonly Batch[]>>
export interface IcmpFeed {
  updatedAt: number
  expiresAt: number
  nodes: ReadonlyMap<string, IcmpSeries>
}

type LossBand = 'green' | 'lime' | 'yellow' | 'orange' | 'red' | 'gray'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function utcMillis(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|\+00:00)$/.test(value)) return
  const t = Date.parse(value)
  if (Number.isFinite(t) && new Date(t).toISOString().slice(0, 19) === value.slice(0, 19)) return t
}

function safeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

export function parseIcmpFeed(raw: unknown, now: number): IcmpFeed | undefined {
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.nodes)) return
  const updatedAt = utcMillis(raw.updated_at)
  if (updatedAt === undefined || updatedAt > now + 60_000 || updatedAt < now - CARRIER_TCP_WINDOW_MS) return
  const nodes = new Map<string, IcmpSeries>()
  for (const [uuid, entry] of Object.entries(raw.nodes)) {
    if (nodes.size >= MAX_NODES) break
    if (uuid.length === 0 || uuid.length > 128 || !isRecord(entry)) continue
    const series: IcmpSeries = {}
    for (const carrier of CARRIERS) {
      const samples: unknown = entry[carrier]
      if (!Array.isArray(samples) || samples.length > MAX_BATCHES) continue
      const batches = new Map<number, Batch>()
      const conflicting = new Set<number>()
      for (const sample of samples) {
        if (!isRecord(sample)) continue
        const { t, sent, received } = sample
        if (!safeInteger(t) || t <= 0 || t < now - RETENTION_MS || t > updatedAt ||
            !safeInteger(sent) || sent < 1 || sent > MAX_SENT ||
            !safeInteger(received) || received < 0 || received > sent || conflicting.has(t)) continue
        const previous = batches.get(t)
        if (previous && (previous.sent !== sent || previous.received !== received)) {
          batches.delete(t)
          conflicting.add(t)
        } else {
          batches.set(t, { t, sent, received })
        }
      }
      if (batches.size) series[carrier] = [...batches.values()].sort((a, b) => a.t - b.t)
    }
    if (Object.keys(series).length) nodes.set(uuid, series)
  }
  return { updatedAt, expiresAt: updatedAt + CARRIER_TCP_WINDOW_MS, nodes }
}

export async function requestIcmpFeed(signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<IcmpFeed | undefined> {
  try {
    const response = await fetcher('/icmp-loss.json', {
      signal, mode: 'same-origin', redirect: 'error', credentials: 'same-origin', cache: 'no-store',
    })
    if (!response.ok || !response.body || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') ||
        Number(response.headers.get('content-length')) > MAX_FEED_BYTES) {
      await response.body?.cancel()
      return
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let size = 0, text = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > MAX_FEED_BYTES) return
        text += decoder.decode(value, { stream: true })
      }
      return parseIcmpFeed(JSON.parse(text + decoder.decode()), Date.now())
    } finally {
      await reader.cancel()
    }
  } catch {
    // The optional feed must never interrupt TCP history or the rest of the page.
    return undefined
  }
}

export function rollingIcmpLoss(samples: readonly Batch[] | undefined, t: number): PacketCounts | undefined {
  let sent = 0, received = 0
  for (const batch of samples ?? []) {
    if (batch.t >= t - CARRIER_TCP_WINDOW_MS && batch.t <= t) {
      sent += batch.sent
      received += batch.received
    }
  }
  return sent > 0 ? { sent, received } : undefined
}

export function icmpLossSegments(samples: readonly Batch[] | undefined, windowEnd: number) {
  // Runs start on even minutes, while the three carriers finish a few seconds apart.
  const firstSlot = Math.round(windowEnd / ICMP_INTERVAL_MS) - ICMP_SEGMENTS + 1
  const segments = Array.from({ length: ICMP_SEGMENTS }, (_, i) => ({
    t: (firstSlot + i) * ICMP_INTERVAL_MS,
    counts: undefined as PacketCounts | undefined,
  }))
  for (const batch of samples ?? []) {
    if (batch.t > windowEnd) continue
    const slot = Math.round(batch.t / ICMP_INTERVAL_MS) - firstSlot
    const segment = segments[slot]
    if (!segment) continue
    const counts = segment.counts ?? (segment.counts = { sent: 0, received: 0 })
    counts.sent += batch.sent
    counts.received += batch.received
  }
  return segments
}

export function icmpLossPercent({ sent, received }: PacketCounts): number {
  return 100 * (sent - received) / sent
}

export function icmpLossBand(counts: PacketCounts | undefined): LossBand {
  if (!counts) return 'gray'
  const { sent, received } = counts
  const lostPctNumerator = 100 * (sent - received)
  if (lostPctNumerator === 0) return 'green'
  if (lostPctNumerator < sent) return 'lime'
  if (lostPctNumerator <= 2 * sent) return 'yellow'
  if (lostPctNumerator < 5 * sent) return 'orange'
  return 'red'
}

export function formatIcmpLoss(counts: PacketCounts | undefined): string {
  if (!counts) return '暂无 ICMP 数据'
  const { sent, received } = counts
  const lost = sent - received
  const percent = Number(icmpLossPercent(counts).toFixed(2))
  return `ICMP 丢包 ${percent}%（丢失 ${lost}/${sent}，收到 ${received}）`
}
