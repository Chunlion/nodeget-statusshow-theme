import { useCallback, useEffect, useState } from 'react'

export type PeakCarrierKey = 'ct' | 'cu' | 'cm'

export interface PeakBucketStats {
  peak_avg_ms: number | null
  offpeak_avg_ms: number | null
  delta_ms: number | null
  delta_pct: number | null
  peak_p95_ms: number | null
  offpeak_p95_ms: number | null
  peak_loss_pct: number | null
  offpeak_loss_pct: number | null
  peak_samples: number
  offpeak_samples: number
  score: number | null
  grade: string
}

export interface PeakCarrierStats extends PeakBucketStats {
  label: string
}

export interface PeakNodeStats {
  node_key: string
  name: string
  region: string
  rank: number
  overall: PeakBucketStats
  carriers: Record<PeakCarrierKey, PeakCarrierStats>
}

export interface PeakSnapshot {
  schema_version: number
  updated_at: string
  window_days: number
  observed_hours: number
  peak_window: string
  nodes: PeakNodeStats[]
}

const PEAK_URL = '/peak-stats.json'
const REFRESH_MS = 300_000

export function usePeakStats() {
  const [data, setData] = useState<PeakSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const [attempt, setAttempt] = useState(0)

  const retry = useCallback(() => {
    setError(null)
    setLoading(true)
    setAttempt(v => v + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch(PEAK_URL, { cache: 'no-store' })
        if (!res.ok) throw new Error(`peak-stats.json ${res.status}`)
        const json = (await res.json()) as PeakSnapshot
        if (!cancelled) {
          setData(json)
          setError(null)
          setLoading(false)
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err : new Error(String(err)))
          setLoading(false)
        }
      }
    }
    load()
    const timer = window.setInterval(load, REFRESH_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [attempt])

  return { data, loading, error, retry }
}
