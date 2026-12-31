import { useCallback, useEffect, useState } from 'react'

export interface MeshNode {
  node_key: string
  name: string
  region: string
  has_target: boolean
}

export interface MeshPair {
  src: string
  dst: string
  avg_ms: number | null
  min_ms: number | null
  max_ms: number | null
  loss_pct: number | null
  samples: number
  status: 'ok' | 'timeout' | 'unavailable'
  stale?: boolean
}

export interface MeshFastLink {
  src: string
  dst: string
  avg_ms: number
  loss_pct: number | null
}

export interface MeshSnapshot {
  schema_version: number
  updated_at: string
  probe_method: string
  samples_per_pair: number
  nodes: MeshNode[]
  pairs: MeshPair[]
  fastest_cross_region?: MeshFastLink[]
}

const MESH_URL = '/mesh.json'
const REFRESH_MS = 300_000

export function useMeshData() {
  const [data, setData] = useState<MeshSnapshot | null>(null)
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
        const res = await fetch(MESH_URL, { cache: 'no-store' })
        if (!res.ok) throw new Error(`mesh.json ${res.status}`)
        const json = (await res.json()) as MeshSnapshot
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
