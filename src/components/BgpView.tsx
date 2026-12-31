import { Fragment, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Info,
  Network,
  RefreshCw,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from './ui/alert'
import { Button } from './ui/button'
import { Flag } from './Flag'
import { useBgpData } from '../hooks/useBgpData'
import { BgpMindmap } from './BgpMindmap'
import { MeshMatrix } from './MeshMatrix'
import { PeakComparison } from './PeakComparison'
import type { BgpHost, BgpIx, BgpPath, BgpPathHop, Node } from '../types'

const REGION_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'HK', label: '香港' },
  { key: 'JP', label: '日本' },
  { key: 'US', label: '美国' },
  { key: 'EU', label: '欧洲' },
] as const

const REGION_RANK: Record<string, number> = { HK: 0, JP: 1, US: 2, DE: 3, ES: 3, FI: 3, SE: 3 }
const CORE_ORDER = ['RETN', 'NTT', 'Arelion', 'Cogent', 'PCCW', 'GTT', 'Lumen', 'HE', 'Tata', '中国三网', 'HKIX', 'Equinix HK', 'DE-CIX', 'AMS-IX']
const CORE_ASNS: Record<number, string> = {
  9002: 'RETN',
  2914: 'NTT',
  1299: 'Arelion',
  174: 'Cogent',
  3491: 'PCCW',
  3257: 'GTT',
  3356: 'Lumen',
  6939: 'HE',
  6453: 'Tata',
  4809: '中国三网',
  4837: '中国三网',
  58453: '中国三网',
  9808: '中国三网',
  56040: '中国三网',
}

function regionBucket(code: string) {
  return code === 'HK' || code === 'JP' || code === 'US' ? code : 'EU'
}

const REGION_NAMES: Record<string, string> = {
  HK: '香港', JP: '日本', US: '美国', DE: '德国', ES: '西班牙', FI: '芬兰', SE: '瑞典',
}

function asnTone(asn: number, name: string) {
  const text = `${asn} ${name}`.toLowerCase()
  if (asn === 9002 || text.includes('retn')) {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/20'
  }
  if (CORE_ASNS[asn] && CORE_ASNS[asn] !== '中国三网') {
    return 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20'
  }
  if (CORE_ASNS[asn] === '中国三网' || /telecom|china unicom|china mobile|cn2|cmi|电信|联通|移动/.test(text)) {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
  }
  return 'bg-secondary text-secondary-foreground border-border/60'
}

function operatorLabel(asn: number, name: string) {
  if (CORE_ASNS[asn]) return CORE_ASNS[asn]
  const text = name.toLowerCase()
  if (text.includes('retn')) return 'RETN'
  if (text.includes('ntt')) return 'NTT'
  if (text.includes('arelion') || text.includes('telia')) return 'Arelion'
  if (text.includes('cogent')) return 'Cogent'
  if (text.includes('pccw')) return 'PCCW'
  if (text.includes('gtt')) return 'GTT'
  if (text.includes('lumen') || text.includes('centurylink')) return 'Lumen'
  if (text.includes('hurricane electric')) return 'HE'
  if (text.includes('tata')) return 'Tata'
  if (/telecom|unicom|mobile|cn2|cmi|电信|联通|移动/.test(text)) return '中国三网'
  return null
}

function ixLabel(name: string) {
  const text = name.toLowerCase()
  if (text.includes('hkix')) return 'HKIX'
  if (text.includes('equinix') && text.includes('hong kong')) return 'Equinix HK'
  if (text.includes('de-cix')) return 'DE-CIX'
  if (text.includes('ams-ix')) return 'AMS-IX'
  return null
}

function hostSearchText(host: BgpHost) {
  const values = [host.name, host.region, host.region_code, host.masked_ip, host.masked_egress_ip]
  for (const asn of host.origin_asns || []) values.push(String(asn.asn), asn.name)
  for (const row of host.upstream_neighbours || []) values.push(String(row.asn), row.name)
  for (const path of host.paths || []) for (const hop of path.hops || []) values.push(String(hop.asn), hop.name)
  for (const ix of [...(host.ix_direct || []), ...(host.ix_upstream || [])]) values.push(ix.name, ix.org_name)
  return values.filter(Boolean).join(' ').toLowerCase()
}

function formatUpdated(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '时间未知'
  return date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Shanghai',
  })
}

function sortHosts(hosts: BgpHost[]) {
  return [...hosts].sort((a, b) => {
    const aRank = a.region_code === 'SE' ? 4 : REGION_RANK[a.region_code] ?? 9
    const bRank = b.region_code === 'SE' ? 4 : REGION_RANK[b.region_code] ?? 9
    return aRank - bRank || a.name.localeCompare(b.name)
  })
}

function alignWithNodeGet(host: BgpHost, nodes: Map<string, Node>) {
  const target = host.name.trim().toLowerCase()
  const node = [...nodes.values()].find(item =>
    item.meta?.name?.trim().toLowerCase() === target || item.source?.trim().toLowerCase() === target,
  )
  if (!node) return host
  const regionCode = node.meta?.region?.trim().toUpperCase()
  return {
    ...host,
    name: node.meta?.name?.trim() || host.name,
    region: REGION_NAMES[regionCode] || host.region,
    region_code: /^[A-Z]{2}$/.test(regionCode) ? regionCode : host.region_code,
  }
}

type Perspective = 'topology' | 'nodes' | 'matrix' | 'mesh' | 'peak'

function initialPerspective(): Perspective {
  const value = window.localStorage.getItem('nodeget.bgp-perspective')
  return value === 'nodes' || value === 'matrix' || value === 'topology' || value === 'mesh' || value === 'peak' ? value : 'topology'
}

export function BgpView({ query, nodes }: { query: string; nodes: Map<string, Node> }) {
  const { data, error, loading, retry } = useBgpData()
  const [region, setRegion] = useState<(typeof REGION_FILTERS)[number]['key']>('all')
  const [perspective, setPerspective] = useState<Perspective>(initialPerspective)
  const [highlight, setHighlight] = useState<string | null>(null)
  const [topologyHost, setTopologyHost] = useState<string | null>(null)

  const hosts = useMemo(() => {
    const source = (data?.hosts || []).map(host => alignWithNodeGet(host, nodes))
    const q = query.trim().toLowerCase()
    return sortHosts(source.filter(host => {
      if (region !== 'all' && regionBucket(host.region_code) !== region) return false
      return !q || hostSearchText(host).includes(q)
    }))
  }, [data, nodes, query, region])

  useEffect(() => {
    window.localStorage.setItem('nodeget.bgp-perspective', perspective)
  }, [perspective])

  useEffect(() => {
    if (!topologyHost || !hosts.some(host => host.name === topologyHost)) {
      setTopologyHost(hosts[0]?.name || null)
    }
  }, [hosts, topologyHost])

  const staleCount = data?.hosts.filter(host => host.stale).length || 0

  useEffect(() => {
    if (!highlight || perspective !== 'nodes') return
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`bgp-host-${highlight}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [highlight, perspective])

  if (loading && !data) return <BgpSkeleton />
  if (error && !data) {
    return (
      <Alert variant="destructive" className="max-w-2xl mx-auto">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>加载 BGP 数据失败</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span>{error.message}</span>
          <Button type="button" size="sm" variant="outline" onClick={retry}>
            <RefreshCw className="h-3.5 w-3.5" /> 重试
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  if (!data) return null

  const filterCounts = new Map(REGION_FILTERS.map(item => [item.key, 0]))
  for (const host of data.hosts) {
    filterCounts.set('all', (filterCounts.get('all') || 0) + 1)
    const bucket = regionBucket(host.region_code)
    filterCounts.set(bucket, (filterCounts.get(bucket) || 0) + 1)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {REGION_FILTERS.map(item => (
            <button
              key={item.key}
              type="button"
              onClick={() => setRegion(item.key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                region === item.key
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground'
              }`}
            >
              {item.label}
              <span className="tabular-nums opacity-70">{filterCounts.get(item.key) || 0}</span>
            </button>
          ))}
          <div className="ml-1 inline-flex shrink-0 items-center gap-0.5 rounded-full bg-muted/60 p-0.5" role="group" aria-label="BGP 视角">
            <button type="button" onClick={() => setPerspective('topology')} className={`rounded-full px-3 py-1 text-xs transition-colors ${perspective === 'topology' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              拓扑导图
            </button>
            <button type="button" onClick={() => setPerspective('nodes')} className={`rounded-full px-3 py-1 text-xs transition-colors ${perspective === 'nodes' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              节点视图
            </button>
            <button type="button" onClick={() => setPerspective('matrix')} className={`rounded-full px-3 py-1 text-xs transition-colors ${perspective === 'matrix' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              运营商矩阵
            </button>
            <button type="button" onClick={() => setPerspective('mesh')} className={`rounded-full px-3 py-1 text-xs transition-colors ${perspective === 'mesh' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              舰队矩阵
            </button>
            <button type="button" onClick={() => setPerspective('peak')} className={`rounded-full px-3 py-1 text-xs transition-colors ${perspective === 'peak' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              晚高峰体检
            </button>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground sm:justify-end">
          <span className="tabular-nums">{data.hosts.length} 台节点 · 更新于 {formatUpdated(data.updated_at)} 北京时间</span>
          <details className="relative">
            <summary className="flex cursor-pointer list-none items-center gap-1 hover:text-foreground">
              <Info className="h-3.5 w-3.5" />数据说明
            </summary>
            <p className="absolute right-0 z-20 mt-2 w-64 rounded-md border border-border bg-popover p-2.5 text-[11px] leading-relaxed text-popover-foreground shadow-lg">
              基于 RIPEstat 与 PeeringDB 公开路由数据，路径是观测统计，不是实时 traceroute。
            </p>
          </details>
        </div>
      </div>

      {staleCount > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {staleCount} 台节点的部分公开数据暂时沿用上次成功结果。
        </div>
      )}

      {perspective === 'mesh' ? (
        <MeshMatrix region={region} query={query} />
      ) : perspective === 'peak' ? (
        <PeakComparison region={region} query={query} />
      ) : hosts.length === 0 ? (
        <div className="card-soft rounded-xl border border-border/60 px-6 py-16 text-center text-sm text-muted-foreground">
          没有匹配的 BGP 节点或运营商
        </div>
      ) : perspective === 'topology' ? (
        <BgpMindmap
          key={`${perspective}-${topologyHost || 'empty'}`}
          hosts={hosts}
          query={query}
          selectedHost={topologyHost}
          onSelectedHost={setTopologyHost}
        />
      ) : perspective === 'nodes' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {hosts.map(host => <BgpNodeCard key={host.name} host={host} highlighted={highlight === host.name} onTopology={() => { setTopologyHost(host.name); setPerspective('topology') }} />)}
        </div>
      ) : (
        <BgpMatrix hosts={hosts} onPick={name => { setHighlight(name); setPerspective('nodes') }} />
      )}
    </div>
  )
}

function AsnBadge({ hop, compact = false }: { hop: BgpPathHop; compact?: boolean }) {
  return (
    <span title={hop.name} className={`inline-flex max-w-full items-center rounded-md border px-1.5 py-0.5 ${compact ? 'text-[11px]' : 'text-xs'} ${asnTone(hop.asn, hop.name)}`}>
      <span className="mr-1 font-mono tabular-nums">AS{hop.asn}</span>
      <span className="max-w-[13rem] truncate">{hop.name}</span>
    </span>
  )
}

function BgpNodeCard({ host, highlighted, onTopology }: { host: BgpHost; highlighted: boolean; onTopology: () => void }) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  return (
    <article id={`bgp-host-${host.name}`} className={`card-soft rounded-xl border border-border/60 p-4 sm:p-5 flex flex-col gap-3.5 transition-colors hover:border-border ${highlighted ? 'ring-1 ring-primary/50' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <Flag code={host.region_code} className="mt-1 shrink-0" />
          <div className="min-w-0">
            <div className="truncate text-base font-semibold tracking-tight">{host.name}</div>
            <div className="text-xs text-muted-foreground">{host.region} · {host.region_code}</div>
          </div>
        </div>
        <div className="flex shrink-0 items-start gap-2">
          <div className="text-right font-mono text-xs tabular-nums text-muted-foreground">
            {host.masked_ip && <div className="text-foreground">{host.masked_ip}</div>}
            {host.masked_egress_ip && <div>出口 {host.masked_egress_ip}</div>}
          </div>
          <button
            type="button"
            onClick={onTopology}
            aria-label={`在拓扑导图中查看 ${host.name}`}
            title="在拓扑导图中查看"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border/60 text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <GitBranch className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-start gap-2 border-t border-border/50 pt-3">
        <span className="shrink-0 text-xs text-muted-foreground">起源 ASN</span>
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {(host.origin_asns || []).map(asn => <AsnBadge key={asn.asn} hop={asn} />)}
          {(host.origin_asns || []).length === 0 && <span className="text-xs text-muted-foreground">暂无</span>}
        </div>
      </div>

      <PathSection paths={host.paths || []} />
      <IxGroup title="本 AS 接入 IX" rows={host.ix_direct || []} />
      <IxGroup title="经上游接入 IX" hint="经上游" rows={host.ix_upstream || []} dashed />

      {host.egress_route && (
        <section className="space-y-2 border-t border-border/50 pt-3">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs font-medium text-muted-foreground">
            <span>独立出口互联</span>
            {host.masked_egress_ip && <span className="font-mono font-normal">{host.masked_egress_ip}</span>}
            <span className="ml-auto font-normal">{host.egress_route.ix_direct?.length || 0} 个直连 IX</span>
          </div>
          <div className="flex items-start gap-2">
            <span className="shrink-0 text-xs text-muted-foreground">出口起源 ASN</span>
            <div className="flex min-w-0 flex-wrap gap-1.5">
              {(host.egress_route.origin_asns || []).map(asn => <AsnBadge key={asn.asn} hop={asn} />)}
              {(host.egress_route.origin_asns || []).length === 0 && <span className="text-xs text-muted-foreground">暂无</span>}
            </div>
          </div>
          {(host.egress_route.topology_direct || []).length > 0 && (
            <div className="flex items-start gap-2">
              <span className="shrink-0 text-xs text-muted-foreground">出口上游</span>
              <div className="flex min-w-0 flex-wrap gap-1.5">
                {(host.egress_route.topology_direct || []).slice(0, 4).map(asn => <AsnBadge key={asn.asn} hop={{ asn: asn.asn, name: CORE_ASNS[asn.asn] || operatorLabel(asn.asn, asn.name || `AS${asn.asn}`) }} compact />)}
              </div>
            </div>
          )}
          {host.egress_route.stale && <div className="text-[11px] text-amber-700 dark:text-amber-300">部分出口数据暂不可用或尚未更新</div>}
        </section>
      )}

      <button type="button" onClick={() => setDetailsOpen(value => !value)} className="flex w-full items-center gap-2 border-t border-border/50 pt-3 text-left text-xs text-muted-foreground transition-colors hover:text-foreground">
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${detailsOpen ? 'rotate-180' : ''}`} />
        <span>查看全部上游邻居 ({host.upstream_total || (host.upstream_neighbours || []).length}) 与更多路径</span>
      </button>
      {detailsOpen && <BgpDetails host={host} />}
      {host.stale && <div className="text-[11px] text-amber-700 dark:text-amber-300">部分数据暂存上次成功结果 · {host.error || '上游接口暂时不可用'}</div>}
    </article>
  )
}

function PathSection({ paths }: { paths: BgpPath[] }) {
  return (
    <section className="space-y-2">
      <div className="text-xs font-medium text-muted-foreground">实测上游路径</div>
      {paths.length === 0 ? <div className="text-xs text-muted-foreground">暂无可用 Looking Glass 路径</div> : paths.slice(0, 3).map((path, index) => (
        <div key={`${index}-${path.hops.map(hop => hop.asn).join('-')}`} className="flex flex-wrap items-center gap-1.5 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {path.hops.map((hop, hopIndex) => <Fragment key={`${hop.asn}-${hopIndex}`}><AsnBadge hop={hop} compact />{hopIndex < path.hops.length - 1 && <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground/60" />}</Fragment>)}
          </div>
          <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">{path.count} 次 · {path.share}%</span>
        </div>
      ))}
    </section>
  )
}

function IxGroup({ title, hint, rows, dashed = false }: { title: string; hint?: string; rows: BgpIx[]; dashed?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  if (rows.length === 0) return null
  const visible = expanded ? rows : rows.slice(0, 5)
  return (
    <section className="space-y-2 border-t border-border/50 pt-3">
      <div className="flex items-baseline gap-2 text-xs font-medium text-muted-foreground"><span>{title}</span>{hint && <span className="text-[10px] font-normal text-muted-foreground/70">{hint}</span>}</div>
      <div className="flex flex-wrap gap-1.5">
        {visible.map((ix, index) => <span key={`${ix.name}-${ix.ix_id || index}`} title={ix.org_name || undefined} className={`rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground ${dashed ? 'border-dashed bg-muted/30' : 'border-border bg-secondary'}`}>{ix.name}</span>)}
        {rows.length > 5 && <button type="button" onClick={() => setExpanded(value => !value)} className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground">{expanded ? '收起' : `+${rows.length - 5}`}</button>}
      </div>
    </section>
  )
}

function BgpDetails({ host }: { host: BgpHost }) {
  const neighbours = host.upstream_neighbours || []
  const extraPaths = (host.paths || []).slice(3)
  return (
    <div className="space-y-3 border-t border-border/50 pt-3">
      {host.egress_route && (host.egress_route.paths || []).length > 0 && (
        <div className="space-y-1.5 border-b border-border/50 pb-3">
          <div className="text-xs font-medium text-muted-foreground">出口 BGP 路径</div>
          {host.egress_route.paths.slice(0, 5).map((path, index) => (
            <div key={`${index}-${path.hops.map(hop => hop.asn).join('-')}`} className="flex flex-wrap items-center gap-1">
              {path.hops.map((hop, hopIndex) => <Fragment key={`${hop.asn}-${hopIndex}`}><AsnBadge hop={hop} compact />{hopIndex < path.hops.length - 1 && <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground/60" />}</Fragment>)}
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{path.count} 次</span>
            </div>
          ))}
        </div>
      )}
      <div>
        <div className="mb-1.5 text-xs font-medium text-muted-foreground">上游邻居</div>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {neighbours.map(row => <div key={`${row.asn}-${row.via_asn || ''}`} className="flex min-w-0 items-center justify-between gap-2 text-xs"><span className="truncate" title={row.name}><span className="mr-1 font-mono tabular-nums">AS{row.asn}</span>{row.name}</span>{row.power != null && <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">{row.power}</span>}</div>)}
        </div>
        {(host.upstream_total || 0) > neighbours.length && <div className="mt-1 text-[11px] text-muted-foreground">大型 AS 仅展示重点 {neighbours.length} 条，合计 {host.upstream_total} 条。</div>}
        {neighbours.length === 0 && <div className="text-xs text-muted-foreground">暂无邻居数据</div>}
      </div>
      {host.upstream_hops?.length > 0 && <div><div className="mb-1.5 text-xs font-medium text-muted-foreground">小型上游的一跳邻居</div><div className="flex flex-wrap gap-1.5">{host.upstream_hops.map((row, index) => <span key={`${row.asn}-${row.via_asn}-${index}`} className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">AS{row.asn} · 经 AS{row.via_asn}</span>)}</div></div>}
      {extraPaths.length > 0 && <div><div className="mb-1.5 text-xs font-medium text-muted-foreground">其他观测路径</div><div className="space-y-1.5">{extraPaths.map((path, index) => <div key={`${index}-${path.hops.map(hop => hop.asn).join('-')}`} className="flex flex-wrap items-center gap-1">{path.hops.map((hop, hopIndex) => <Fragment key={`${hop.asn}-${hopIndex}`}><AsnBadge hop={hop} compact />{hopIndex < path.hops.length - 1 && <ChevronRight className="h-3 w-3 text-muted-foreground/60" />}</Fragment>)}<span className="font-mono text-[11px] tabular-nums text-muted-foreground">{path.count} 次</span></div>)}</div></div>}
    </div>
  )
}

function BgpMatrix({ hosts, onPick }: { hosts: BgpHost[]; onPick: (name: string) => void }) {
  const rows = useMemo(() => {
    const values = new Map<string, { label: string; asn?: number; hosts: Map<string, boolean> }>()
    const add = (label: string | null, host: BgpHost, direct: boolean, asn?: number) => {
      if (!label) return
      const row = values.get(label) || { label, asn, hosts: new Map<string, boolean>() }
      row.asn = row.asn ?? asn
      row.hosts.set(host.name, (row.hosts.get(host.name) || false) || direct)
      values.set(label, row)
    }
    for (const host of hosts) {
      for (const origin of host.origin_asns || []) add(operatorLabel(origin.asn, origin.name), host, true, origin.asn)
      for (const path of host.paths || []) for (const [index, hop] of path.hops.entries()) add(operatorLabel(hop.asn, hop.name), host, index === 0, hop.asn)
      for (const ix of host.ix_direct || []) add(ixLabel(ix.name), host, true)
      for (const ix of host.ix_upstream || []) add(ixLabel(ix.name), host, false)
    }
    return [...values.values()].sort((a, b) => (CORE_ORDER.indexOf(a.label) < 0 ? 99 : CORE_ORDER.indexOf(a.label)) - (CORE_ORDER.indexOf(b.label) < 0 ? 99 : CORE_ORDER.indexOf(b.label)) || a.label.localeCompare(b.label))
  }, [hosts])

  if (rows.length === 0) {
    return <div className="card-soft rounded-xl border border-border/60 px-6 py-16 text-center text-sm text-muted-foreground">当前筛选没有足够的核心运营商或 IX 数据。</div>
  }
  return (
    <div className="card-soft overflow-hidden rounded-xl border border-border/60">
      <div className="flex items-center gap-2 border-b border-border/50 px-4 py-3 text-xs text-muted-foreground"><Network className="h-3.5 w-3.5" />点击主机芯片可回到节点视图并定位节点</div>
      <div className="divide-y divide-border/50">
        {rows.map(row => <div key={row.label} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4"><div className="w-36 shrink-0"><div className="text-sm font-medium">{row.label}</div>{row.asn && <div className="font-mono text-[11px] tabular-nums text-muted-foreground">AS{row.asn}</div>}</div><div className="flex min-w-0 flex-wrap gap-1.5">{[...row.hosts.entries()].map(([name, direct]) => { const host = hosts.find(item => item.name === name); if (!host) return null; return <button key={name} type="button" onClick={() => onPick(name)} title={direct ? '本 AS 或直连' : '经上游观测'} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-2 py-1 text-xs transition-colors hover:border-primary hover:bg-accent"><Flag code={host.region_code} className="h-2.5 w-4" /><span>{name}</span><span className="text-[10px] text-muted-foreground">{direct ? '直连' : '经上游'}</span></button>})}</div></div>)}
      </div>
    </div>
  )
}

function BgpSkeleton() {
  return <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{Array.from({ length: 4 }, (_, index) => <div key={index} className="card-soft min-h-[350px] animate-pulse rounded-xl border border-border/60 p-4 sm:p-5"><div className="h-5 w-32 rounded bg-muted" /><div className="mt-3 h-3 w-20 rounded bg-muted" /><div className="mt-8 h-px bg-muted" /><div className="mt-5 h-5 w-2/3 rounded bg-muted" /><div className="mt-4 h-10 rounded bg-muted" /><div className="mt-4 h-10 rounded bg-muted" /><div className="mt-8 h-px bg-muted" /></div>)}</div>
}
