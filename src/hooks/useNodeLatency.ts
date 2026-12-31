import { useEffect, useRef, useState } from 'react'
import { taskQuery } from '../api/methods'
import type { BackendPool } from '../api/pool'
import type { TaskQueryCondition, TaskQueryResult } from '../types'

const WINDOW_MS = 60 * 60 * 1000
const REFRESH_MS = 60_000 // TCP jobs update once per minute.
const QUERY_TIMEOUT_MS = 20_000
const LONG_QUERY_LIMIT = 5000

interface LatencyData {
  pingData: TaskQueryResult[]
  tcpData: TaskQueryResult[]
  loading: boolean
}

const EMPTY_DATA: LatencyData = { pingData: [], tcpData: [], loading: false }

function clean(rows: unknown): TaskQueryResult[] | undefined {
  if (!Array.isArray(rows)) return undefined
  return rows
    .filter((r): r is TaskQueryResult => r !== null && typeof r === 'object' &&
      typeof r.cron_source === 'string' && r.cron_source.length > 0 && r.cron_source !== '未知' &&
      typeof r.timestamp === 'number' && Number.isFinite(r.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp)
}

export function useNodeLatency(
  pool: BackendPool | null,
  source: string | null,
  uuid: string | null,
  tcpWindowMs = WINDOW_MS,
) {
  const [state, setState] = useState<{
    pool: BackendPool; source: string; uuid: string; tcpWindowMs: number; data: LatencyData
  } | null>(null)
  const inFlight = useRef<Promise<unknown> | null>(null)

  useEffect(() => {
    setState(null)

    if (!pool || !source || !uuid) return
    const entry = pool.entries.find(e => e.name === source)
    if (!entry) return

    let cancelled = false
    let running = false
    let nextPollAt = Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    let { pingData, tcpData } = EMPTY_DATA
    let tcpLoadedAt: number | undefined
    const publish = (loading: boolean) => {
      setState({ pool, source, uuid, tcpWindowMs, data: { pingData, tcpData, loading } })
    }

    const fetchOnce = async () => {
      if (cancelled || running || document.hidden) return
      running = true
      publish(true)
      // RPCs cannot be cancelled. Let a superseded selection's batch settle first.
      if (inFlight.current) await inFlight.current
      if (cancelled) return
      if (document.hidden) {
        running = false
        publish(false)
        return
      }
      const now = Date.now()
      const window: [number, number] = [now - WINDOW_MS, now]
      const tcpStart = now - tcpWindowMs
      // After a long history load, re-fetch recent observations so late task results still update.
      const tcpQueryStart = tcpLoadedAt === undefined || tcpWindowMs <= WINDOW_MS
        ? tcpStart : Math.max(tcpStart, tcpLoadedAt - 2 * REFRESH_MS)
      const tcpWindow: [number, number] = [tcpQueryStart, now]
      const tcpConditions: TaskQueryCondition[] = [{ uuid }, { timestamp_from_to: tcpWindow }, { type: 'tcp_ping' }]
      if (now - tcpQueryStart > WINDOW_MS) tcpConditions.push({ limit: LONG_QUERY_LIMIT })

      const batch = Promise.allSettled([
        taskQuery(
          entry.client,
          [{ uuid }, { timestamp_from_to: window }, { type: 'ping' }],
          QUERY_TIMEOUT_MS,
        ),
        taskQuery(
          entry.client,
          tcpConditions,
          QUERY_TIMEOUT_MS,
        ),
      ])
      inFlight.current = batch
      const [ping, tcp] = await batch
      inFlight.current = null

      if (cancelled) return
      if (ping.status === 'fulfilled') pingData = clean(ping.value) ?? pingData
      if (tcp.status === 'fulfilled') {
        const updated = clean(tcp.value)
        if (updated) {
          const earlier = tcpQueryStart > tcpStart ? tcpData.filter(row => {
            const t = row.timestamp < 1_000_000_000_000 ? row.timestamp * 1000 : row.timestamp
            return t >= tcpStart && t < tcpQueryStart
          }) : []
          tcpData = [...earlier, ...updated]
          tcpLoadedAt = now
        }
      }
      publish(false)
      running = false
      nextPollAt = Date.now() + REFRESH_MS
      schedule()
    }

    function schedule() {
      clearTimeout(timer)
      if (cancelled || running || document.hidden) return
      const delay = nextPollAt - Date.now()
      if (delay > 0) timer = setTimeout(fetchOnce, delay)
      else void fetchOnce()
    }

    document.addEventListener('visibilitychange', schedule)
    schedule()
    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [pool, source, uuid, tcpWindowMs])

  // Effect cleanup happens after render; never expose the old selection in that render.
  return state?.pool === pool && state.source === source && state.uuid === uuid && state.tcpWindowMs === tcpWindowMs
    ? state.data
    : EMPTY_DATA
}
