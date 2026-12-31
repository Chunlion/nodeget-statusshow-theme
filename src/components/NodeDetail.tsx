import { lazy, memo, Suspense, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import * as echarts from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Flag } from './Flag'
import { StatusDot } from './StatusDot'
import { bytes, pct, relativeAge, uptime } from '../utils/format'
import { deriveUsage, displayName, distroLogo, osLabel, virtLabel } from '../utils/derive'
import { cycleProgress, hasCost, remainingDays, remainingValue } from '../utils/cost'
import { cn, strokeColor } from '../utils/cn'
import {
  buildLatencyChart,
  buildLatencySeriesSamples,
  carryLastValidSamples,
  computeLatencyStats,
  isIsolatedSample,
  niceAxisMax,
  smoothSeriesSamples,
  type ChartPoint,
  type ChartSeries,
  type SeriesSample,
} from '../utils/latency'
import { useNodeLatency } from '../hooks/useNodeLatency'
import type { BackendPool } from '../api/pool'
import type { HistorySample, LatencyType, Node, TaskQueryResult } from '../types'

echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, SVGRenderer])

const NodeIpQuality = lazy(() =>
  import('./NodeIpQuality').then(module => ({ default: module.NodeIpQuality })),
)

const TCP_RANGE_OPTIONS = [15, 30, 60, 120, 180, 360]
const TCP_RANGE_MAX_MINUTES = TCP_RANGE_OPTIONS[TCP_RANGE_OPTIONS.length - 1]
type DetailTab = 'overview' | 'ip-quality'

function readDetailTab(): DetailTab {
  return new URLSearchParams(window.location.search).get('detailTab') === 'ip-quality' ? 'ip-quality' : 'overview'
}

const TOOLTIP_STYLE = {
  background: 'hsl(var(--popover))',
  border: '1px solid hsl(var(--border))',
  borderRadius: 6,
  fontSize: 11,
}

interface Props {
  node: Node | null
  onClose: () => void
  showSource?: boolean
  pool: BackendPool | null
}

export function NodeDetail({ node, onClose, showSource, pool }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  const [tcpMinutes, setTcpMinutes] = useState(180)
  const [detailTab, setDetailTab] = useState<DetailTab>(readDetailTab)

  useEffect(() => {
    if (!node) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [node, onClose])

  useEffect(() => {
    setDetailTab(readDetailTab())
  }, [node?.uuid])

  useEffect(() => {
    const onPopState = () => setDetailTab(readDetailTab())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    const url = new URL(window.location.href)
    if (!node) {
      url.searchParams.delete('detailTab')
    } else if (detailTab === 'ip-quality') {
      url.searchParams.set('detailTab', 'ip-quality')
    } else {
      url.searchParams.delete('detailTab')
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  }, [node, detailTab])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    setStuck(false)
    const onScroll = () => {
      const h = headerRef.current?.offsetHeight ?? 60
      setStuck(el.scrollTop > h)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [node])

  const { pingData, tcpData, loading: latencyLoading } = useNodeLatency(
    pool,
    node?.source ?? null,
    node?.uuid ?? null,
    tcpMinutes * 60_000,
  )

  if (!node) return null

  const u = deriveUsage(node)
  const d = node.dynamic
  const s = node.static?.system
  const cpu = node.static?.cpu
  const tags = node.meta?.tags ?? []
  const virt = virtLabel(node)
  const logo = distroLogo(node)
  const swap =
    d?.total_swap && d.used_swap != null ? (d.used_swap / d.total_swap) * 100 : undefined
  const loadAvg =
    d?.load_one != null && d?.load_five != null && d?.load_fifteen != null
      ? `${d.load_one.toFixed(2)} / ${d.load_five.toFixed(2)} / ${d.load_fifteen.toFixed(2)}`
      : null
  const history = node.history || []
  const hasBilling = hasCost(node.meta)
  const cycleDays = remainingDays(node.meta.expireTime)
  const cycleValue = remainingValue(node.meta)
  const cycleProgressValue = hasBilling && node.meta.priceCycle > 0 ? cycleProgress(node.meta) : undefined
  const cycleUnit = node.meta.priceUnit || '$'
  const cyclePrice = node.meta.price > 0 ? `${cycleUnit}${node.meta.price}/${node.meta.priceCycle}天` : '费用未设置'
  const cycleRemaining = cycleDays == null
    ? '剩余未设置'
    : cycleDays < 0
      ? `已过期 ${Math.abs(cycleDays)} 天`
      : `剩 ${cycleDays} 天`
  const cycleSecondLine = node.meta.expireTime
    ? `到期 ${formatExpireDate(node.meta.expireTime)}`
    : `剩余价值 ${cycleUnit}${cycleValue.toFixed(2)}`
  const cpuModel = compactCpuModel(cpu?.brand || cpu?.per_core?.[0]?.brand)
  const cpuCoreLabel = cpu?.physical_cores != null
    ? `${cpu.physical_cores} 物理 / ${cpu.logical_cores ?? '—'} 逻辑`
    : cpu?.per_core?.length
      ? `${cpu.per_core.length} 核`
      : '核心数 —'
  const hostSummary = [
    s?.system_host_name || displayName(node),
    osLabel(node),
    [s?.arch || s?.cpu_arch, virt].filter(Boolean).join(' / '),
  ].filter(Boolean).join(' · ') || '—'
  const runtimeSummary = [s?.system_kernel || s?.system_kernel_version, uptime(d?.uptime)]
    .filter(Boolean).join(' · ') || '—'
  const trafficSummary = `↑发送 ${d?.total_transmitted != null ? bytes(d.total_transmitted) : '—'} · ↓接收 ${d?.total_received != null ? bytes(d.total_received) : '—'}`
  const billingSummary = hasBilling
    ? `剩余价值 ${cycleUnit}${cycleValue.toFixed(2)} · 周期 ${node.meta.priceCycle > 0 ? `${node.meta.priceCycle} 天` : '未设置'}`
    : `数据更新 ${relativeAge(d?.timestamp)}`

  return (
    <div
      ref={scrollRef}
      className="fixed inset-0 z-50 bg-background overflow-y-auto animate-in fade-in duration-150"
    >
      <div
        ref={headerRef}
        className={`sticky top-0 z-30 isolate border-b border-border/60 bg-background/95 shadow-sm backdrop-blur-md transition-shadow duration-200 ${
          stuck ? 'shadow-black/5 dark:shadow-black/20' : ''
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center gap-2 sm:gap-3">
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="返回" className="shrink-0">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <StatusDot online={node.online} />
          {logo && (
            <img src={logo} alt="" className="w-5 h-5 shrink-0 object-contain" loading="lazy" />
          )}
          <span className="font-semibold truncate min-w-0">{displayName(node)}</span>
          <Flag code={node.meta?.region} className="shrink-0" />
          <div className="ml-auto flex flex-wrap gap-1.5 shrink-0">
            {node.meta?.region && <Badge variant="secondary">{node.meta.region}</Badge>}
            {showSource && (
              <Badge variant="secondary" className="hidden sm:inline-flex">
                {node.source}
              </Badge>
            )}
            {virt && <Badge variant="secondary">{virt}</Badge>}
            {tags.map(t => (
              <Badge key={t} variant="outline">
                {t}
              </Badge>
            ))}
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-2">
          <div className="inline-flex rounded-full border border-border/60 bg-muted/50 p-0.5" role="tablist" aria-label="节点详情分段">
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === 'overview'}
              onClick={() => setDetailTab('overview')}
              className={cn('rounded-full px-3.5 py-1.5 text-xs transition-colors', detailTab === 'overview' ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
            >
              运行概况
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === 'ip-quality'}
              onClick={() => setDetailTab('ip-quality')}
              className={cn('rounded-full px-3.5 py-1.5 text-xs transition-colors', detailTab === 'ip-quality' ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
            >
              IP 与解锁
            </button>
          </div>
        </div>
      </div>

      {detailTab === 'ip-quality' ? (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <Suspense fallback={<div className="py-20 text-center text-sm text-muted-foreground">加载 IP 与解锁模块中…</div>}>
            <NodeIpQuality node={node} />
          </Suspense>
        </div>
      ) : <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        <Section title="综合概览" className="border-border/60 p-4 sm:p-5">
          <div className={cn(
            'mx-auto grid max-w-5xl grid-cols-2 justify-items-center gap-x-3 gap-y-7 sm:grid-cols-4 lg:gap-x-5',
            hasBilling ? 'lg:grid-cols-5' : 'lg:grid-cols-4',
          )}>
            <Ring
              label="CPU"
              value={u.cpu}
              details={[
                loadAvg ? `负载 ${loadAvg}` : '负载 —',
                [cpuCoreLabel, cpuModel].filter(Boolean).join(' · ') || '核心与型号 —',
              ]}
            />
            <Ring
              label="内存"
              value={u.mem}
              details={[
                u.memTotal ? `${bytes(u.memUsed)} / ${bytes(u.memTotal)}` : '—',
                `进程 ${d?.process_count ?? '—'} · TCP/UDP ${d?.tcp_connections ?? '—'} / ${d?.udp_connections ?? '—'}`,
              ]}
            />
            <Ring
              label="磁盘"
              value={u.disk}
              details={[
                u.diskTotal ? `${bytes(u.diskUsed)} / ${bytes(u.diskTotal)}` : '—',
                `读 ${d?.read_speed != null ? `${bytes(d.read_speed)}/s` : '—'} · 写 ${d?.write_speed != null ? `${bytes(d.write_speed)}/s` : '—'}`,
              ]}
            />
            <Ring
              label="Swap"
              value={swap}
              details={[
                d?.total_swap ? `${bytes(d.used_swap)} / ${bytes(d.total_swap)}` : '—',
                d?.total_swap ? '交换区使用量' : '未配置',
              ]}
            />
            {hasBilling && (
              <Ring
                label="周期"
                value={cycleProgressValue}
                progressClass={cycleStrokeColor(cycleProgressValue, cycleDays)}
                details={[`${cyclePrice} · ${cycleRemaining}`, cycleSecondLine]}
              />
            )}
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-border/50 pt-3.5 text-xs lg:grid-cols-4">
            <OverviewMeta label="主机与系统" value={hostSummary} />
            <OverviewMeta label="内核与运行" value={runtimeSummary} />
            <OverviewMeta label="累计流量" value={trafficSummary} />
            <OverviewMeta label="计费与到期" value={billingSummary} />
          </div>
        </Section>

        {history.length > 1 && (
          <Section title={`近 ${history.length * 2} 秒趋势`}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Spark
                data={history}
                dataKey="cpu"
                label="CPU %"
                stroke="#3b82f6"
                domain={[0, 100]}
                format={pct}
              />
              <Spark
                data={history}
                dataKey="mem"
                label="内存 %"
                stroke="#10b981"
                domain={[0, 100]}
                format={pct}
              />
              <Spark
                data={history}
                dataKey="netIn"
                label="下行"
                stroke="#8b5cf6"
                format={v => `${bytes(v)}/s`}
              />
              <Spark
                data={history}
                dataKey="netOut"
                label="上行"
                stroke="#f59e0b"
                format={v => `${bytes(v)}/s`}
              />
            </div>
          </Section>
        )}

        <LatencyBlock
          title="TCP Ping"
          rows={tcpData}
          type="tcp_ping"
          loading={latencyLoading}
          tcpMinutes={tcpMinutes}
          onTcpMinutesChange={setTcpMinutes}
        />
        <LatencyBlock title="Ping" rows={pingData} type="ping" loading={latencyLoading} />

      </div>}
    </div>
  )
}

function Section({ title, children, controls, className }: { title: string; children: ReactNode; controls?: ReactNode; className?: string }) {
  return (
    <Card className={cn('p-5', className)}>
      {controls ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">{title}</div>
          {controls}
        </div>
      ) : <div className="text-xs uppercase tracking-wide text-muted-foreground mb-3">{title}</div>}
      {children}
    </Card>
  )
}

function Ring({ label, value, details, progressClass }: {
  label: string
  value?: number
  details?: readonly (string | undefined)[]
  progressClass?: string
}) {
  const r = 40
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(100, value ?? 0))
  const hasValue = Number.isFinite(value)
  const lines = [details?.[0], details?.[1]]

  return (
    <div className="flex min-w-0 w-full flex-col items-center gap-2">
      <div className="relative h-24 w-24 sm:h-28 sm:w-28">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle
            cx="50" cy="50" r={r}
            fill="none" strokeWidth={8}
            className="stroke-secondary"
          />
          {hasValue && (
            <circle
              cx="50" cy="50" r={r}
              fill="none" strokeWidth={8}
              className={progressClass || strokeColor(value)}
              strokeDasharray={c}
              strokeDashoffset={c - (c * v) / 100}
              strokeLinecap="round"
              style={{ transition: 'stroke-dashoffset 400ms ease' }}
            />
          )}
        </svg>
        <div className="absolute inset-0 flex items-center justify-center text-base font-semibold tabular-nums sm:text-lg">
          {pct(value)}
        </div>
      </div>
      <div className="text-sm font-medium">{label}</div>
      <div className="w-full max-w-[12rem] space-y-0.5 text-center text-[11px] leading-4 text-muted-foreground tabular-nums">
        {lines.map((line, index) => (
          <div key={index} className="truncate" title={line || undefined}>
            {line || '—'}
          </div>
        ))}
      </div>
    </div>
  )
}

function cycleStrokeColor(progress?: number, days?: number | null) {
  if (days == null || progress == null) return 'stroke-muted-foreground/40'
  if (days <= 3 || progress < 10) return 'stroke-red-500'
  if (days <= 7 || progress <= 30) return 'stroke-amber-500'
  return 'stroke-emerald-500'
}

function OverviewMeta({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="whitespace-normal break-words font-mono text-xs leading-4 tabular-nums" title={value}>
        {value}
      </div>
    </div>
  )
}

function compactCpuModel(value?: string) {
  return value
    ?.replace(/\(R\)|\(TM\)/gi, '')
    .replace(/\s+CPU\b/gi, '')
    .replace(/\s+Processor\b/gi, '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+@\s*[\d.]+\s*(?:GHz|MHz)?/i, '')
    .replace(/\s+/g, ' ')
    .trim() || ''
}

function formatExpireDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0] || value
}

interface SparkProps {
  data: HistorySample[]
  dataKey: keyof HistorySample
  label: string
  stroke: string
  domain?: [number, number]
  format: (v: number) => string
}

function Spark({ data, dataKey, label, stroke, domain, format }: SparkProps) {
  const last = Number(data.at(-1)?.[dataKey] ?? 0)
  const id = `g-${dataKey}`
  return (
    <div className="rounded-md border bg-card/50 p-3">
      <div className="flex justify-between text-[11px] mb-1">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono">{format(last)}</span>
      </div>
      <div className="h-20">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={stroke} stopOpacity={0.35} />
                <stop offset="100%" stopColor={stroke} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="t" hide />
            <YAxis hide domain={domain ?? ['auto', 'auto']} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={t => new Date(t).toLocaleTimeString()}
              formatter={(v: number) => [format(v), label]}
            />
            <Area
              type="monotone"
              dataKey={dataKey}
              stroke={stroke}
              strokeWidth={1.5}
              fill={`url(#${id})`}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function formatTcpRange(minutes: number) {
  return minutes % 60 === 0 ? '近 ' + minutes / 60 + ' 小时' : '近 ' + minutes + ' 分钟'
}

function TcpRangeSelector({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) {
  const [custom, setCustom] = useState(false)
  const [input, setInput] = useState(String(minutes))
  const fieldStyle = 'h-7 rounded-md border bg-background px-2 text-xs'
  const pill = (active: boolean) =>
    cn(
      'h-7 rounded-full px-2.5 text-xs tabular-nums transition-colors',
      active ? 'bg-foreground text-background font-medium' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
    )

  return (
    <div className="flex flex-wrap items-center gap-1">
      <div className="flex flex-wrap items-center gap-0.5 rounded-full bg-muted/50 p-0.5" role="group" aria-label="TCP Ping 时间范围">
        {TCP_RANGE_OPTIONS.map(value => (
          <button key={value} type="button" className={pill(!custom && minutes === value)}
                  aria-pressed={!custom && minutes === value}
                  onClick={() => { setCustom(false); onChange(value) }}>
            {value < 60 ? `${value} 分钟` : `${value / 60} 小时`}
          </button>
        ))}
        <button type="button" className={pill(custom || !TCP_RANGE_OPTIONS.includes(minutes))}
                aria-pressed={custom} onClick={() => { setInput(String(minutes)); setCustom(c => !c) }}>
          自定义
        </button>
      </div>
      {custom && (
        <form className="flex items-center gap-1.5" onSubmit={event => {
          event.preventDefault()
          onChange(Number(input))
        }}>
          <input type="number" aria-label="观察分钟数" required min={1} max={TCP_RANGE_MAX_MINUTES} step={1}
                 className={cn(fieldStyle, 'w-20 tabular-nums')} value={input}
                 onChange={event => setInput(event.currentTarget.value)} />
          <span className="text-xs text-muted-foreground">分钟</span>
          <button type="submit" className={cn(fieldStyle, 'hover:bg-muted')}>应用</button>
        </form>
      )}
    </div>
  )
}

interface LatencyBlockProps {
  title: string
  rows: TaskQueryResult[]
  type: LatencyType
  loading: boolean
  tcpMinutes?: number
  onTcpMinutesChange?: (minutes: number) => void
}

const ms = (v: number) => `${v.toFixed(1)} ms`

type ChartMode = 'latency' | 'loss' | 'smooth'

const CHART_MODES: { key: ChartMode; label: string }[] = [
  { key: 'latency', label: '延迟' },
  { key: 'loss', label: '丢包' },
  { key: 'smooth', label: '平滑峰值' },
]

const shortName = (name: string) => name.replace(/^tcping-/, '')

function formatAxisTime(t: number, spanMs: number) {
  const d = new Date(t)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return spanMs > 24 * 60 * 60_000 ? `${d.getMonth() + 1}/${d.getDate()} ${hm}` : hm
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character] || character))
}

function latestAtOrBefore(samples: readonly SeriesSample[], t: number) {
  let lo = 0
  let hi = samples.length - 1
  let found: SeriesSample | undefined
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (samples[mid].t <= t) {
      found = samples[mid]
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return found
}

function cssHsl(name: string, fallback: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value ? `hsl(${value})` : fallback
}

interface LatencyChartCanvasProps {
  data: ChartPoint[]
  series: ChartSeries[]
  visibleSeries: ChartSeries[]
  samples: Map<string, SeriesSample[]>
  drawn: Map<string, SeriesSample[]>
  lossBars: { t: number; lossBar: number }[]
  mode: ChartMode
  spanMs: number
  yMax: number
  type: LatencyType
}

const LatencyChartCanvas = memo(function LatencyChartCanvas({
  data,
  series,
  visibleSeries,
  samples,
  drawn,
  lossBars,
  mode,
  spanMs,
  yMax,
  type,
}: LatencyChartCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.EChartsType | null>(null)
  const resizeFrame = useRef<number | undefined>(undefined)
  const [themeRevision, setThemeRevision] = useState(0)

  useEffect(() => {
    const observer = new MutationObserver(() => setThemeRevision(value => value + 1))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  const option = useMemo(() => {
    const foreground = cssHsl('--foreground', 'hsl(222 47% 11%)')
    const muted = cssHsl('--muted-foreground', 'hsl(220 9% 46%)')
    const border = cssHsl('--border', 'hsl(220 14% 92%)')
    const popover = cssHsl('--popover', 'hsl(0 0% 100%)')
    const lossFill = getComputedStyle(document.documentElement).getPropertyValue('--loss-bar-fill').trim() || 'rgba(220, 38, 38, 0.44)'
    const lineSeries = mode === 'loss' ? [] : visibleSeries.map(item => {
      const rawList = drawn.get(item.name) ?? []
      const list = carryLastValidSamples(rawList)
      return {
        type: 'line',
        name: item.name,
        data: list.map((sample, index) => ({
          value: [sample.t, sample.value],
          symbol: isIsolatedSample(rawList, index) ? 'circle' : 'none',
          symbolSize: isIsolatedSample(rawList, index) ? 4 : 0,
        })),
        showSymbol: true,
        connectNulls: false,
        smooth: false,
        lineStyle: { color: item.color, width: 1.5 },
        itemStyle: { color: item.color },
        emphasis: { lineStyle: { width: 2 } },
        animation: false,
      }
    })
    const barSeries = lossBars.length > 0 ? [{
      type: 'bar',
      name: '丢包',
      yAxisIndex: 1,
      data: lossBars.map(({ t, lossBar }) => [t, lossBar]),
      barWidth: 4,
      itemStyle: { color: lossFill },
      tooltip: { show: false },
      animation: false,
      z: 1,
    }] : []

    const formatter = (raw: unknown) => {
      const params = Array.isArray(raw) ? raw : [raw]
      const axisValue = Number((params[0] as { axisValue?: number | string } | undefined)?.axisValue)
      if (!Number.isFinite(axisValue)) return ''
      let point = data.find(item => item.t === axisValue)
      if (!point && data.length) {
        point = data.reduce((best, item) => Math.abs(item.t - axisValue) < Math.abs(best.t - axisValue) ? item : best, data[0])
      }
      const rows = visibleSeries.map(item => {
        const rawObservation = latestAtOrBefore(samples.get(item.name) ?? [], axisValue)
        const observation = rawObservation ?? point?.observations.get(item.name)
        const value = !observation
          ? '—'
          : observation.value === null
            ? (type === 'tcp_ping' ? '连接失败' : '探测失败')
            : ms(observation.value)
        return `<div style="display:flex;align-items:center;gap:8px;line-height:18px"><span style="width:7px;height:7px;border-radius:50%;background:${item.color};display:inline-block"></span><span style="flex:1">${escapeHtml(shortName(item.name))}</span><b style="font-variant-numeric:tabular-nums;font-weight:500">${escapeHtml(value)}</b></div>`
      }).join('')
      return `<div style="min-width:160px"><div style="margin-bottom:4px;color:${muted};font-variant-numeric:tabular-nums">${new Date(axisValue).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>${rows}</div>`
    }

    return {
      animation: false,
      grid: { left: 0, right: 12, top: 10, bottom: 0, containLabel: true },
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'line', lineStyle: { color: muted, width: 1, type: 'dashed', opacity: 0.45 } },
        formatter,
        backgroundColor: popover,
        borderColor: border,
        borderWidth: 1,
        textStyle: { color: foreground, fontFamily: 'Inter, PingFang SC, sans-serif', fontSize: 11 },
        extraCssText: 'box-shadow:0 8px 24px -12px rgba(15,23,42,.18);',
      },
      xAxis: {
        type: 'time',
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: muted, fontSize: 11, hideOverlap: true, formatter: (value: number) => formatAxisTime(value, spanMs) },
        splitLine: { show: false },
      },
      yAxis: [
        {
          type: 'value',
          min: 0,
          max: yMax,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: muted, fontSize: 11 },
          splitLine: { lineStyle: { color: border, opacity: 0.7 } },
        },
        { type: 'value', min: 0, max: 380, show: false },
      ],
      series: [...barSeries, ...lineSeries],
    }
  }, [data, drawn, lossBars, mode, samples, series, spanMs, themeRevision, type, visibleSeries, yMax])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const chart = echarts.init(host, undefined, { renderer: 'svg' })
    chartRef.current = chart
    const resizeObserver = new ResizeObserver(() => {
      if (resizeFrame.current != null) return
      resizeFrame.current = requestAnimationFrame(() => {
        resizeFrame.current = undefined
        chart.resize()
      })
    })
    resizeObserver.observe(host)
    return () => {
      resizeObserver.disconnect()
      if (resizeFrame.current != null) cancelAnimationFrame(resizeFrame.current)
      chart.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    chartRef.current?.setOption(option, { notMerge: true, lazyUpdate: true })
  }, [option])

  return <div ref={hostRef} className="h-full w-full" role="img" aria-label="延迟与丢包历史图" />
})

const LatencyBlock = memo(function LatencyBlock({ title, rows, type, loading, tcpMinutes, onTcpMinutesChange }: LatencyBlockProps) {
  const { data, series } = useMemo(() => buildLatencyChart(rows, type), [rows, type])
  const samples = useMemo(() => buildLatencySeriesSamples(rows, type), [rows, type])
  const stats = useMemo(() => computeLatencyStats(rows, type), [rows, type])
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const [mode, setMode] = useState<ChartMode>('latency')
  const empty = data.length === 0

  const visibleSeries = series.filter(s => !hidden.has(s.name))

  const drawn = useMemo(() => {
    const out = new Map<string, SeriesSample[]>()
    for (const [name, list] of samples) out.set(name, mode === 'smooth' ? smoothSeriesSamples(list) : list)
    return out
  }, [samples, mode])

  const yMax = useMemo(() => {
    let max = 0
    for (const s of visibleSeries) for (const p of drawn.get(s.name) ?? []) if (p.value != null && p.value > max) max = p.value
    return niceAxisMax(max)
  }, [drawn, hidden, series])

  const spanMs = data.length > 1 ? data[data.length - 1].t - data[0].t : 0

  // Leonetlab-style loss ticks: one bottom-anchored red bar per timestamp where any
  // visible route failed. Height follows the share of visible routes that failed there
  // (min 12, max 100) on a hidden 0-380 axis, so the tallest bar is ~26% of the plot.
  const lossBars = useMemo(() => {
    const failed = new Map<number, number>()
    for (const s of visibleSeries) {
      for (const p of samples.get(s.name) ?? []) {
        if (p.value === null) failed.set(p.t, (failed.get(p.t) ?? 0) + 1)
      }
    }
    const denom = Math.max(1, visibleSeries.length)
    return [...failed.entries()]
      .sort(([a], [b]) => a - b)
      .map(([t, n]) => ({ t, lossBar: Math.max(12, Math.min(100, (n / denom) * 100)) }))
  }, [samples, hidden, series])

  if (type === 'ping' && empty) return null

  const toggle = (name: string) =>
    setHidden(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  const allHidden = series.length > 0 && series.every(s => hidden.has(s.name))
  const controls = type === 'tcp_ping' && tcpMinutes != null && onTcpMinutesChange
    ? <TcpRangeSelector minutes={tcpMinutes} onChange={onTcpMinutesChange} />
    : undefined

  return (
    <Section title={title + ' · ' + (tcpMinutes != null ? formatTcpRange(tcpMinutes) : '近 1 小时')} controls={controls} className="latency-block">
      {stats.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-3">
          {stats.map(s => (
            <button
              key={s.name}
              type="button"
              onClick={() => toggle(s.name)}
              aria-pressed={!hidden.has(s.name)}
              className={cn(
                'relative overflow-hidden rounded-lg border bg-card px-3 py-2 pl-3.5 text-left transition-opacity hover:bg-muted/40',
                hidden.has(s.name) && 'opacity-40',
              )}
            >
              <span className="absolute inset-y-0 left-0 w-1" style={{ background: s.color }} />
              <div className="flex items-center gap-1 text-xs font-medium">
                <span className="truncate">{shortName(s.name)}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[11px] text-muted-foreground tabular-nums font-mono">
                <span className="text-sm text-foreground">{s.avg != null ? `${Math.round(s.avg)}ms` : '—'}</span>
                <span>·</span>
                <span className={cn(s.lossRate !== null && s.lossRate >= 5 && 'text-red-500 font-medium')}>
                  {s.lossRate !== null ? `${s.lossRate.toFixed(2)}%` : '—'}
                </span>
                <span>·</span>
                <span>{s.jitter != null ? `抖动 ${s.jitter.toFixed(2)}ms` : '抖动 —'}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-0.5 rounded-full bg-muted/50 p-0.5" role="group" aria-label="图表模式">
          {CHART_MODES.map(m => (
            <button
              key={m.key}
              type="button"
              aria-pressed={mode === m.key}
              onClick={() => setMode(m.key)}
              className={cn(
                'h-7 rounded-full px-3 text-xs transition-colors',
                mode === m.key ? 'bg-background text-emerald-600 dark:text-emerald-400 font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs">
          <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setHidden(new Set())}>全选</button>
          <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setHidden(new Set(series.map(s => s.name)))}>全不选</button>
          {allHidden && <span className="text-muted-foreground">已隐藏全部线路</span>}
        </div>
      </div>

      <div className="relative h-72">
        {empty && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
            {loading ? '加载中…' : `暂无 ${type} 数据`}
          </div>
        )}
        {!empty && (
          <LatencyChartCanvas
            data={data}
            series={series}
            visibleSeries={visibleSeries}
            samples={samples}
            drawn={drawn}
            lossBars={lossBars}
            mode={mode}
            spanMs={spanMs}
            yMax={yMax}
            type={type}
          />
        )}
        {!empty && loading && (
          <div className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
        )}
      </div>

      {series.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          {series.map(s => (
            <button
              key={s.name}
              type="button"
              onClick={() => toggle(s.name)}
              className={cn(
                'flex items-center gap-1.5 text-xs text-muted-foreground transition-opacity hover:text-foreground',
                hidden.has(s.name) && 'opacity-35 line-through',
              )}
            >
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
              {shortName(s.name)}
            </button>
          ))}
        </div>
      )}
    </Section>
  )
})
