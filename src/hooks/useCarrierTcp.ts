import { useEffect, useState } from 'react'
import { taskQuery } from '../api/methods'
import type { BackendPool } from '../api/pool'
import { buildCarrierTcpSeries, CARRIERS, CARRIER_TCP_CITY, CARRIER_TCP_WINDOW_MS, type CarrierTcpSeries } from '../utils/latency'

const REFRESH_MS = 60_000

interface Snapshot {
  windowEnd: number
  bySource: Map<string, Map<string, CarrierTcpSeries>>
}

const EMPTY: Snapshot = { windowEnd: 0, bySource: new Map() }

export function useCarrierTcp(pool: BackendPool | null) {
  const [snapshot, setSnapshot] = useState(EMPTY)

  useEffect(() => {
    setSnapshot(EMPTY)
    if (!pool) return
    let stopped = false
    let refreshing = false

    const refresh = async () => {
      if (document.visibilityState === 'hidden' || refreshing) return
      refreshing = true
      const windowEnd = Date.now()
      try {
        const { ok } = await pool.fanout(async client => {
          // An unfiltered query can hit NodeGet's row limit before the window is covered.
          const routes = await Promise.allSettled(CARRIERS.map(carrier => taskQuery(client, [
            { timestamp_from_to: [windowEnd - CARRIER_TCP_WINDOW_MS, windowEnd] },
            { type: 'tcp_ping' }, { cron_source: `tcping-${CARRIER_TCP_CITY}${carrier}` },
          ])))
          return routes.flatMap(route => route.status === 'fulfilled' ? route.value ?? [] : [])
        })
        if (!stopped) setSnapshot({
          windowEnd,
          bySource: new Map(ok.map(({ source, rows }) => [source, buildCarrierTcpSeries(rows, windowEnd)])),
        })
      } finally {
        refreshing = false
      }
    }

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return
      setSnapshot(prev => Date.now() - prev.windowEnd > REFRESH_MS ? EMPTY : prev)
      void refresh()
    }

    void refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [pool])

  return snapshot
}