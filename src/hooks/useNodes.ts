import { useEffect, useMemo, useState } from 'react'
import { BackendPool } from '../api/pool'
import { dynamicSummaryMulti, kvGetMulti, listAgentUuids, staticDataMulti } from '../api/methods'
import { isOnline } from '../utils/status'
import type { DynamicSummary, HistorySample, Node, NodeMeta, SiteConfig } from '../types'

type Agent = Pick<Node, 'uuid' | 'source' | 'meta' | 'static'>

interface BackendError {
  source: string
  error: unknown
}

const STATIC_FIELDS = ['cpu', 'system']
const DYNAMIC_FIELDS = [
  'cpu_usage',
  'used_memory',
  'total_memory',
  'available_memory',
  'used_swap',
  'total_swap',
  'total_space',
  'available_space',
  'read_speed',
  'write_speed',
  'receive_speed',
  'transmit_speed',
  'total_received',
  'total_transmitted',
  'load_one',
  'load_five',
  'load_fifteen',
  'uptime',
  'boot_time',
  'process_count',
  'tcp_connections',
  'udp_connections',
]
const META_KEYS = [
  'metadata_name',
  'metadata_region',
  'metadata_tags',
  'metadata_hidden',
  'metadata_virtualization',
  'metadata_latitude',
  'metadata_longitude',
  'metadata_order',
  'metadata_price',
  'metadata_price_unit',
  'metadata_price_cycle',
  'metadata_expire_time',
]
const DYN_INTERVAL_MS = 2000
const BOOTSTRAP_RETRY_MIN_MS = 5000
const BOOTSTRAP_RETRY_MAX_MS = 15000
const HISTORY_LIMIT = 60

function emptyMeta(): NodeMeta {
  return {
    name: '',
    region: '',
    tags: [],
    hidden: false,
    virtualization: '',
    lat: null,
    lng: null,
    order: 0,
    price: 0,
    priceUnit: '$',
    priceCycle: 30,
    expireTime: '',
  }
}

function blankAgent(uuid: string, source: string): Agent {
  return { uuid, source, meta: emptyMeta(), static: {} }
}

function parseMeta(raw: Record<string, unknown>): NodeMeta {
  const lat = Number(raw.metadata_latitude)
  const lng = Number(raw.metadata_longitude)
  const order = Number(raw.metadata_order)
  const price = Number(raw.metadata_price)
  const cycle = Number(raw.metadata_price_cycle)
  return {
    name: raw.metadata_name ? String(raw.metadata_name) : '',
    region: raw.metadata_region ? String(raw.metadata_region) : '',
    tags: Array.isArray(raw.metadata_tags) ? raw.metadata_tags.filter(Boolean) : [],
    hidden: Boolean(raw.metadata_hidden),
    virtualization: raw.metadata_virtualization ? String(raw.metadata_virtualization) : '',
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    order: Number.isFinite(order) ? order : 0,
    price: Number.isFinite(price) ? price : 0,
    priceUnit: raw.metadata_price_unit ? String(raw.metadata_price_unit) : '$',
    priceCycle: Number.isFinite(cycle) && cycle > 0 ? cycle : 30,
    expireTime: raw.metadata_expire_time ? String(raw.metadata_expire_time) : '',
  }
}

function sampleFrom(row: DynamicSummary): HistorySample {
  const memTotal = row.total_memory || 0
  const diskTotal = row.total_space || 0
  return {
    t: row.timestamp,
    cpu: row.cpu_usage ?? null,
    mem: memTotal && row.used_memory != null ? (row.used_memory / memTotal) * 100 : null,
    disk:
      diskTotal && row.available_space != null
        ? ((diskTotal - row.available_space) / diskTotal) * 100
        : null,
    netIn: row.receive_speed ?? 0,
    netOut: row.transmit_speed ?? 0,
  }
}

interface NodesState {
  config: SiteConfig
  pool: BackendPool
  agents: Map<string, Agent>
  live: Map<string, DynamicSummary>
  history: Map<string, HistorySample[]>
  errors: BackendError[]
  loading: boolean
}

export function useNodes(config: SiteConfig | null) {
  const [state, setState] = useState<NodesState | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!config?.site_tokens?.length) {
      setState(null)
      return
    }
    const pool = new BackendPool(config.site_tokens)
    let disposed = false
    let initialRemaining = pool.entries.length
    setState({ config, pool, agents: new Map(), live: new Map(), history: new Map(), errors: [], loading: true })
    const publish = (update: (previous: NodesState) => NodesState) => {
      if (!disposed) setState(previous => previous?.pool === pool ? update(previous) : previous)
    }

    const sources = pool.entries.map(({ name: source, client }) => {
      let uuids: string[] | undefined
      let needsMeta = true
      let needsStatic = true
      let initial = true
      let bootstrapRunning = false
      let dynamicRunning = false
      let retryDelay = BOOTSTRAP_RETRY_MIN_MS
      let retryAt = Date.now()
      let retryTimer: ReturnType<typeof setTimeout> | undefined

      async function tickDynamic() {
        if (disposed || document.hidden || dynamicRunning || !uuids?.length) return
        dynamicRunning = true
        try {
          const updates = await dynamicSummaryMulti(client, uuids, DYNAMIC_FIELDS)
          if (!updates?.length) return
          publish(previous => {
            const live = new Map(previous.live)
            const history = new Map(previous.history)
            for (const row of updates) {
              if (previous.agents.get(row.uuid)?.source !== source) continue
              live.set(row.uuid, row)
              const arr = history.get(row.uuid) || []
              const sample = sampleFrom(row)
              if (arr[arr.length - 1]?.t !== sample.t) {
                history.set(row.uuid, arr.concat(sample).slice(-HISTORY_LIMIT))
              }
            }
            return { ...previous, live, history }
          })
        } catch {
          // Keep the last sample when a dynamic poll fails.
        } finally {
          dynamicRunning = false
        }
      }

      async function loadMeta(discovered: string[]) {
        const items = discovered.flatMap(u => META_KEYS.map(key => ({ namespace: u, key })))
        const rows = await kvGetMulti(client, items)
        if (disposed) return
        const grouped = new Map<string, Record<string, unknown>>()
        for (const row of rows ?? []) {
          if (!row || row.value == null) continue
          let bucket = grouped.get(row.namespace)
          if (!bucket) grouped.set(row.namespace, (bucket = {}))
          bucket[row.key] = row.value
        }
        publish(previous => {
          const agents = new Map(previous.agents)
          for (const uuid of discovered) {
            const cur = agents.get(uuid)
            if (cur?.source === source) agents.set(uuid, { ...cur, meta: parseMeta(grouped.get(uuid) ?? {}) })
          }
          return { ...previous, agents }
        })
        needsMeta = false
      }

      async function loadStatic(discovered: string[]) {
        const rows = await staticDataMulti(client, discovered, STATIC_FIELDS)
        if (disposed) return
        publish(previous => {
          const agents = new Map(previous.agents)
          for (const row of rows ?? []) {
            const cur = agents.get(row.uuid)
            if (cur?.source === source) agents.set(row.uuid, { ...cur, static: row })
          }
          return { ...previous, agents }
        })
        needsStatic = false
      }

      const bootstrapDone = () => uuids !== undefined && (!uuids.length || (!needsMeta && !needsStatic))

      async function bootstrap() {
        if (disposed || document.hidden || bootstrapRunning || bootstrapDone()) return
        bootstrapRunning = true
        let seeded = false
        try {
          if (!uuids) {
            const discovered = await listAgentUuids(client) ?? []
            if (disposed) return
            uuids = discovered
            seeded = true
            publish(previous => {
              const agents = new Map(previous.agents)
              for (const uuid of discovered) {
                if (!agents.has(uuid)) agents.set(uuid, blankAgent(uuid, source))
              }
              return { ...previous, agents }
            })
          }
          // Visibility may change while discovery is in flight; defer the next RPCs.
          if (uuids.length) {
            if (document.hidden) return
            const results = await Promise.allSettled([
              needsMeta ? loadMeta(uuids) : undefined,
              needsStatic ? loadStatic(uuids) : undefined,
            ])
            const failure = results.find(result => result.status === 'rejected')
            if (failure) throw failure.reason
          }
          publish(previous => previous.errors.some(e => e.source === source)
            ? { ...previous, errors: previous.errors.filter(e => e.source !== source) }
            : previous)
        } catch (error) {
          publish(previous => previous.errors.some(e => e.source === source)
            ? previous
            : { ...previous, errors: [...previous.errors, { source, error }] })
          retryAt = Date.now() + retryDelay
          retryDelay = Math.min(retryDelay * 2, BOOTSTRAP_RETRY_MAX_MS)
        } finally {
          bootstrapRunning = false
          scheduleBootstrap()
          const firstDynamic = seeded ? tickDynamic() : undefined
          if (initial) {
            initial = false
            if (firstDynamic) await firstDynamic
            if (--initialRemaining === 0) publish(previous => ({ ...previous, loading: false }))
          }
        }
      }

      function scheduleBootstrap() {
        clearTimeout(retryTimer)
        if (disposed || document.hidden || bootstrapRunning || bootstrapDone()) return
        const delay = retryAt - Date.now()
        if (delay > 0) retryTimer = setTimeout(bootstrap, delay)
        else void bootstrap()
      }

      return { scheduleBootstrap, tickDynamic, stop: () => clearTimeout(retryTimer) }
    })

    const tickDynamic = () => { for (const source of sources) void source.tickDynamic() }
    const onVisibilityChange = () => {
      for (const source of sources) source.scheduleBootstrap()
      if (!document.hidden) tickDynamic()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    for (const source of sources) source.scheduleBootstrap()
    const dynTimer = setInterval(tickDynamic, DYN_INTERVAL_MS)
    const clockTimer = setInterval(() => setTick(t => t + 1), 5000)
    return () => {
      disposed = true
      clearInterval(dynTimer)
      clearInterval(clockTimer)
      for (const source of sources) source.stop()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      pool.close()
    }
  }, [config])

  // A config change renders before React runs the previous effect's cleanup.
  const current = state?.config === config ? state : null
  const nodes = useMemo(() => {
    const now = Date.now()
    const out = new Map<string, Node>()
    if (!current) return out
    for (const [uuid, a] of current.agents) {
      const dyn = current.live.get(uuid) || null
      out.set(uuid, {
        ...a,
        dynamic: dyn,
        history: current.history.get(uuid) || [],
        online: isOnline(dyn?.timestamp, now),
      })
    }
    return out
  }, [current, tick])

  return {
    nodes,
    errors: current?.errors ?? [],
    loading: current?.loading ?? Boolean(config?.site_tokens?.length),
    pool: current?.pool ?? null,
  }
}
