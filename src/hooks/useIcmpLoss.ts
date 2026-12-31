import { useEffect, useState } from 'react'
import { requestIcmpFeed, type IcmpFeed } from '../utils/icmpLoss'

const POLL_MS = 120_000
const TIMEOUT_MS = 10_000

// One poller per page, independent of card count and view changes.
export function useIcmpLoss(enabled: boolean) {
  const [feed, setFeed] = useState<IcmpFeed>()

  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let pollTimer: ReturnType<typeof setTimeout> | undefined
    let expiryTimer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined

    const refresh = async () => {
      controller = new AbortController()
      const request = controller
      const timeout = setTimeout(() => request.abort(), TIMEOUT_MS)
      try {
        const next = await requestIcmpFeed(request.signal)
        if (stopped) return
        clearTimeout(expiryTimer)
        setFeed(next)
        if (next) expiryTimer = setTimeout(() => setFeed(undefined), Math.max(0, next.expiresAt - Date.now()))
      } finally {
        clearTimeout(timeout)
        if (!stopped) pollTimer = setTimeout(refresh, POLL_MS)
      }
    }

    pollTimer = setTimeout(refresh, 0)
    return () => {
      stopped = true
      controller?.abort()
      clearTimeout(pollTimer)
      clearTimeout(expiryTimer)
    }
  }, [enabled])

  return enabled && feed && feed.expiresAt >= Date.now() ? feed : undefined
}
