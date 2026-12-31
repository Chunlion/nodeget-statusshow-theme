import { useMemo, useState } from 'react'
import { AlertTriangle, Award, Clock, RefreshCw } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from './ui/alert'
import { Button } from './ui/button'
import { Flag } from './Flag'
import {
  usePeakStats,
  type PeakBucketStats,
  type PeakCarrierKey,
  type PeakNodeStats,
} from '../hooks/usePeakStats'

interface Props {
  region?: string
  query?: string
}

type CarrierFilter = 'all' | PeakCarrierKey

const FILTER_OPTIONS: { key: CarrierFilter; label: string }[] = [
  { key: 'all', label: '综合' },
  { key: 'ct', label: '电信' },
  { key: 'cu', label: '联通' },
  { key: 'cm', label: '移动' },
]

const CARRIER_KEYS: { key: PeakCarrierKey; label: string }[] = [
  { key: 'ct', label: '电信' },
  { key: 'cu', label: '联通' },
  { key: 'cm', label: '移动' },
]

function regionBucket(code: string) {
  return code === 'HK' || code === 'JP' || code === 'US' ? code : 'EU'
}

function formatUpdated(iso: string) {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt)
}

function gradeBadgeTone(grade: string) {
  switch (grade) {
    case 'S':
      return 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
    case 'A':
      return 'border-sky-500/35 bg-sky-500/15 text-sky-700 dark:text-sky-300'
    case 'B':
      return 'border-indigo-500/35 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
    case 'C':
      return 'border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300'
    case 'D':
      return 'border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-300'
    default:
      return 'border-border bg-muted text-muted-foreground'
  }
}

function pickBucket(node: PeakNodeStats, filter: CarrierFilter): PeakBucketStats {
  return filter === 'all' ? node.overall : node.carriers[filter]
}

function isWarningBucket(b: PeakBucketStats) {
  return (b.peak_loss_pct !== null && b.peak_loss_pct >= 5) || (b.delta_pct !== null && b.delta_pct >= 25)
}

function isSevereBucket(b: PeakBucketStats) {
  return (b.peak_loss_pct !== null && b.peak_loss_pct >= 12) || (b.delta_pct !== null && b.delta_pct >= 40)
}

function formatDelta(ms: number | null, pct: number | null) {
  if (ms === null) return '—'
  const sign = ms > 0 ? '+' : ''
  const pctStr = pct !== null ? ` (${pct > 0 ? '+' : ''}${pct.toFixed(1)}%)` : ''
  return `${sign}${ms.toFixed(1)}ms${pctStr}`
}

export function PeakComparison({ region = 'all', query = '' }: Props) {
  const { data, loading, error, retry } = usePeakStats()
  const [carrier, setCarrier] = useState<CarrierFilter>('all')

  const rankedNodes = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = (data?.nodes || []).filter(n => {
      if (region !== 'all' && regionBucket(n.region) !== region) return false
      if (q && !n.name.toLowerCase().includes(q) && !n.region.toLowerCase().includes(q)) return false
      return true
    })
    return [...filtered].sort((a, b) => {
      const ba = pickBucket(a, carrier)
      const bb = pickBucket(b, carrier)
      const sa = ba.score ?? -1
      const sb = bb.score ?? -1
      if (sb !== sa) return sb - sa
      const la = ba.peak_loss_pct ?? 999
      const lb = bb.peak_loss_pct ?? 999
      if (la !== lb) return la - lb
      return (ba.peak_avg_ms ?? 9999) - (bb.peak_avg_ms ?? 9999)
    })
  }, [data, region, query, carrier])

  if (loading && !data) {
    return (
      <div className="space-y-3">
        <div className="h-12 animate-pulse rounded-xl bg-muted/50" />
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-36 animate-pulse rounded-xl bg-muted/40" />
          ))}
        </div>
      </div>
    )
  }

  if (error && !data) {
    return (
      <Alert variant="destructive" className="max-w-2xl mx-auto">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>加载晚高峰体检数据失败</AlertTitle>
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

  const bestNode = rankedNodes[0]

  return (
    <div className="space-y-4">
      <div className="card-soft flex flex-col gap-3 rounded-xl border border-border/60 p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-full bg-muted/60 p-0.5" role="group" aria-label="运营商筛选">
            {FILTER_OPTIONS.map(opt => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setCarrier(opt.key)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  carrier === opt.key
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {bestNode && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-700 dark:text-emerald-300">
              <Award className="h-3.5 w-3.5 shrink-0" />
              <span>抗晚高峰榜首：{bestNode.name}</span>
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>晚高峰 {data.peak_window} vs 日常 · 观测 {data.observed_hours}h · 更新于 {formatUpdated(data.updated_at)}</span>
        </div>
      </div>

      {rankedNodes.length === 0 ? (
        <div className="card-soft rounded-xl border border-border/60 px-6 py-12 text-center text-sm text-muted-foreground">
          没有匹配的节点
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {rankedNodes.map((node, index) => {
            const active = pickBucket(node, carrier)
            const severe = isSevereBucket(active)
            const warn = !severe && isWarningBucket(active)
            return (
              <article
                key={node.node_key}
                className={`card-soft rounded-xl border p-4 transition-colors ${
                  severe
                    ? 'border-rose-500/35 bg-rose-500/[0.03]'
                    : warn
                      ? 'border-amber-500/35 bg-amber-500/[0.03]'
                      : 'border-border/60 hover:border-border'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs font-semibold tabular-nums text-muted-foreground">
                      {index + 1}
                    </span>
                    <Flag code={node.region} className="shrink-0" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-foreground">{node.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                        <span>
                          日常 {active.offpeak_avg_ms !== null ? `${active.offpeak_avg_ms.toFixed(1)}ms` : '—'} → 晚高峰{' '}
                          <strong className="text-foreground">
                            {active.peak_avg_ms !== null ? `${active.peak_avg_ms.toFixed(1)}ms` : '—'}
                          </strong>
                        </span>
                        <span className={(active.delta_pct ?? 0) >= 25 ? 'font-semibold text-rose-500' : ''}>
                          {formatDelta(active.delta_ms, active.delta_pct)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-lg font-bold leading-none text-foreground">
                        {active.score !== null ? active.score : '—'}
                      </div>
                      <div className={`mt-1 text-[10px] ${
                        (active.peak_loss_pct ?? 0) >= 12
                          ? 'font-semibold text-rose-500'
                          : (active.peak_loss_pct ?? 0) >= 5
                            ? 'font-semibold text-amber-600 dark:text-amber-400'
                            : 'text-muted-foreground'
                      }`}>
                        晚丢包 {active.peak_loss_pct !== null ? `${active.peak_loss_pct.toFixed(1)}%` : '—'}
                      </div>
                    </div>
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border font-mono text-sm font-bold ${gradeBadgeTone(active.grade)}`}
                    >
                      {active.grade}
                    </span>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  {CARRIER_KEYS.map(c => {
                    const cb = node.carriers[c.key]
                    const cSevere = isSevereBucket(cb)
                    const cWarn = !cSevere && isWarningBucket(cb)
                    const selected = carrier === c.key
                    return (
                      <div
                        key={c.key}
                        className={`rounded-lg border px-2.5 py-2 text-[11px] transition-colors ${
                          selected
                            ? 'border-primary/50 bg-primary/5'
                            : cSevere
                              ? 'border-rose-500/30 bg-rose-500/5'
                              : cWarn
                                ? 'border-amber-500/30 bg-amber-500/5'
                                : 'border-border/50 bg-muted/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-medium text-foreground">{c.label}</span>
                          <span className={`rounded border px-1 py-0 text-[10px] font-mono font-semibold ${gradeBadgeTone(cb.grade)}`}>
                            {cb.grade}
                          </span>
                        </div>
                        <div className="mt-1 font-mono tabular-nums text-muted-foreground">
                          <span>{cb.offpeak_avg_ms !== null ? Math.round(cb.offpeak_avg_ms) : '—'}</span>
                          <span className="mx-0.5">→</span>
                          <span className="font-semibold text-foreground">
                            {cb.peak_avg_ms !== null ? `${Math.round(cb.peak_avg_ms)}ms` : '—'}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] tabular-nums">
                          <span className={(cb.peak_loss_pct ?? 0) >= 5 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}>
                            丢包 {cb.peak_loss_pct !== null ? `${cb.peak_loss_pct.toFixed(1)}%` : '—'}
                          </span>
                          <span className={(cb.delta_pct ?? 0) >= 25 ? 'text-rose-500' : 'text-muted-foreground'}>
                            {cb.delta_pct !== null ? `${cb.delta_pct > 0 ? '+' : ''}${cb.delta_pct.toFixed(0)}%` : ''}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
