import { useCallback, useEffect, useState } from 'react'
import type { BgpFeed } from '../types'

const BGP_URL = '/bgp.json'

async function readBgp(): Promise<BgpFeed> {
  const response = await fetch(BGP_URL, { cache: 'no-store', credentials: 'same-origin' })
  if (!response.ok) throw new Error(`bgp.json ${response.status}`)
  const contentType = response.headers.get('content-type')?.toLowerCase() || ''
  if (!contentType.includes('application/json')) {
    throw new Error('BGP 数据响应不是 JSON，请检查 /bgp.json 路由')
  }
  const value = (await response.json()) as BgpFeed
  if (!value || !Array.isArray(value.hosts)) throw new Error('BGP 数据格式无效')
  return value
}

export function useBgpData() {
  const [data, setData] = useState<BgpFeed | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  const retry = useCallback(() => setAttempt(value => value + 1), [])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    readBgp()
      .then(value => alive && setData(value))
      .catch(value => alive && setError(value instanceof Error ? value : new Error(String(value))))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [attempt])

  return { data, error, loading, retry }
}
