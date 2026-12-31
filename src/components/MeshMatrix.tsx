import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowLeftRight, RefreshCw, Zap } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from './ui/alert'
import { Button } from './ui/button'
import { Flag } from './Flag'
import { useMeshData, type MeshNode, type MeshPair } from '../hooks/useMeshData'

interface Props {
  region?: string
  query?: string
}

function regionBucket(code: string) {
  return code === 'HK' || code === 'JP' || code === 'US' ? code : 'EU'
}

function shortLabel(name: string) {
  const parts = name.split('·').map(s => s.trim())
  return parts.length > 1 ? parts.slice(1).join(' · ') : name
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

function cellTone(pair: MeshPair | undefined) {
  if (!pair || pair.status !== 'ok' || pair.avg_ms === null) {
    return 'bg-muted/35 text-muted-foreground/60 border-border/40'
  }
  if (pair.avg_ms < 60) {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
  }
  if (pair.avg_ms < 150) {
    return 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25'
  }
  if (pair.avg_ms < 220) {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
  }
  return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25'
}

export function MeshMatrix({ region = 'all', query = '' }: Props) {
  const { data, loading, error, retry } = useMeshData()
  const [hovered, setHovered] = useState<{ src: string; dst: string } | null>(null)
  const [pinned, setPinned] = useState<{ src: string; dst: string } | null>(null)

  const pairMap = useMemo(() => {
    const map = new Map<string, MeshPair>()
    for (const p of data?.pairs || []) {
      map.set(`${p.src}->${p.dst}`, p)
    }
    return map
  }, [data])

  const nodeMap = useMemo(() => {
    const map = new Map<string, MeshNode>()
    for (const n of data?.nodes || []) map.set(n.node_key, n)
    return map
  }, [data])

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (data?.nodes || []).filter(n => {
      if (region !== 'all' && regionBucket(n.region) !== region) return false
      if (q && !n.name.toLowerCase().includes(q) && !n.region.toLowerCase().includes(q)) return false
      return true
    })
  }, [data, region, query])

  const cols = data?.nodes || []
  const activeFocus = hovered || pinned

  const topLinks = useMemo(() => {
    if (!data) return []
    const links = data.fastest_cross_region || []
    return links.slice(0, 3).map(item => ({
      ...item,
      srcNode: nodeMap.get(item.src),
      dstNode: nodeMap.get(item.dst),
    })).filter(item => item.srcNode && item.dstNode)
  }, [data, nodeMap])

  if (loading && !data) {
    return (
      <div className="card-soft rounded-xl border border-border/60 p-6">
        <div className="h-5 w-48 animate-pulse rounded bg-muted/60" />
        <div className="mt-4 h-72 animate-pulse rounded-lg bg-muted/40" />
      </div>
    )
  }

  if (error && !data) {
    return (
      <Alert variant="destructive" className="max-w-2xl mx-auto">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>加载舰队互联矩阵失败</AlertTitle>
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

  const fwd = activeFocus ? pairMap.get(`${activeFocus.src}->${activeFocus.dst}`) : undefined
  const rev = activeFocus ? pairMap.get(`${activeFocus.dst}->${activeFocus.src}`) : undefined
  const focusSrc = activeFocus ? nodeMap.get(activeFocus.src) : undefined
  const focusDst = activeFocus ? nodeMap.get(activeFocus.dst) : undefined

  return (
    <div className="space-y-4">
      {topLinks.length > 0 && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {topLinks.map((item, idx) => (
            <button
              key={`${item.src}-${item.dst}`}
              type="button"
              onClick={() => setPinned({ src: item.src, dst: item.dst })}
              className="card-soft flex items-center justify-between gap-2 rounded-xl border border-border/60 px-3.5 py-2.5 text-left transition-colors hover:border-emerald-500/40"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  <Zap className="h-3 w-3 shrink-0" />
                  <span>最快跨区链路 #{idx + 1}</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 truncate text-xs font-medium text-foreground">
                  <Flag code={item.srcNode!.region} className="shrink-0" />
                  <span className="truncate">{shortLabel(item.srcNode!.name)}</span>
                  <span className="text-muted-foreground">→</span>
                  <Flag code={item.dstNode!.region} className="shrink-0" />
                  <span className="truncate">{shortLabel(item.dstNode!.name)}</span>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-mono text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-300">
                  {item.avg_ms.toFixed(1)} ms
                </div>
                <div className="text-[10px] tabular-nums text-muted-foreground">
                  丢包 {(item.loss_pct ?? 0).toFixed(0)}%
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="card-soft rounded-xl border border-border/60 p-3.5 sm:p-4">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-foreground">舰队两两实时互联矩阵</span>
            <span className="text-muted-foreground tabular-nums">
              {data.nodes.length} 节点 · 更新于 {formatUpdated(data.updated_at)} 北京时间
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/25 bg-emerald-500/15 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300">&lt;60ms</span>
            <span className="inline-flex items-center gap-1 rounded border border-sky-500/25 bg-sky-500/15 px-1.5 py-0.5 text-sky-700 dark:text-sky-300">60–150ms</span>
            <span className="inline-flex items-center gap-1 rounded border border-amber-500/25 bg-amber-500/15 px-1.5 py-0.5 text-amber-700 dark:text-amber-300">150–220ms</span>
            <span className="inline-flex items-center gap-1 rounded border border-rose-500/25 bg-rose-500/15 px-1.5 py-0.5 text-rose-700 dark:text-rose-300">&gt;220ms</span>
          </div>
        </div>

        <div className="mb-3 flex min-h-[38px] flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-1.5 text-xs">
          {activeFocus && focusSrc && focusDst ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <ArrowLeftRight className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <Flag code={focusSrc.region} />
                  {focusSrc.name}
                </span>
                <span className="text-muted-foreground">↔</span>
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <Flag code={focusDst.region} />
                  {focusDst.name}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                <span>
                  去程:{' '}
                  {fwd?.status === 'ok' && fwd.avg_ms !== null
                    ? `${fwd.avg_ms.toFixed(1)}ms (丢包 ${(fwd.loss_pct ?? 0).toFixed(0)}%)`
                    : fwd?.status === 'unavailable'
                      ? '无目标端口'
                      : '超时'}
                </span>
                <span className="text-border">|</span>
                <span>
                  回程:{' '}
                  {rev?.status === 'ok' && rev.avg_ms !== null
                    ? `${rev.avg_ms.toFixed(1)}ms (丢包 ${(rev.loss_pct ?? 0).toFixed(0)}%)`
                    : rev?.status === 'unavailable'
                      ? '无目标端口'
                      : '超时'}
                </span>
              </div>
            </>
          ) : (
            <span className="text-muted-foreground">悬停或点击任意单元格，对比该对节点的去程 / 回程实时延迟与丢包。</span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-[150px] bg-card/95 px-2 py-1.5 text-left text-[11px] font-medium text-muted-foreground backdrop-blur">
                  源节点 \ 目标
                </th>
                {cols.map(col => {
                  const isColFocus = activeFocus?.dst === col.node_key
                  return (
                    <th
                      key={col.node_key}
                      className={`min-w-[82px] rounded-md px-1.5 py-1.5 text-center font-medium transition-colors ${
                        isColFocus ? 'bg-primary/10 text-foreground' : 'text-muted-foreground'
                      }`}
                    >
                      <div className="flex flex-col items-center gap-1">
                        <Flag code={col.region} />
                        <span className="max-w-[78px] truncate text-[11px]">{shortLabel(col.name)}</span>
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {filteredRows.map(row => {
                const isRowFocus = activeFocus?.src === row.node_key
                return (
                  <tr key={row.node_key}>
                    <td
                      className={`sticky left-0 z-10 rounded-md px-2 py-1.5 font-medium backdrop-blur transition-colors ${
                        isRowFocus ? 'bg-primary/10 text-foreground' : 'bg-card/95 text-foreground/90'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Flag code={row.region} className="shrink-0" />
                        <span className="truncate max-w-[130px]">{shortLabel(row.name)}</span>
                      </div>
                    </td>
                    {cols.map(col => {
                      if (row.node_key === col.node_key) {
                        return (
                          <td key={col.node_key} className="rounded-md bg-muted/20 px-1.5 py-2 text-center text-muted-foreground/40">
                            —
                          </td>
                        )
                      }
                      const pair = pairMap.get(`${row.node_key}->${col.node_key}`)
                      const isCellFocus = activeFocus?.src === row.node_key && activeFocus?.dst === col.node_key
                      const isAxisFocus = activeFocus?.src === row.node_key || activeFocus?.dst === col.node_key
                      return (
                        <td
                          key={col.node_key}
                          onMouseEnter={() => setHovered({ src: row.node_key, dst: col.node_key })}
                          onMouseLeave={() => setHovered(null)}
                          onClick={() => setPinned({ src: row.node_key, dst: col.node_key })}
                          className={`cursor-pointer rounded-md border px-1.5 py-1.5 text-center font-mono tabular-nums transition-all ${cellTone(pair)} ${
                            isCellFocus ? 'ring-2 ring-primary/70 scale-[1.03]' : isAxisFocus ? 'brightness-105' : ''
                          }`}
                        >
                          {pair?.status === 'ok' && pair.avg_ms !== null ? (
                            <div className="leading-tight">
                              <div className="text-[12px] font-semibold">
                                {pair.avg_ms < 10 ? pair.avg_ms.toFixed(1) : Math.round(pair.avg_ms)}
                                <span className="ml-0.5 text-[10px] font-normal opacity-70">ms</span>
                              </div>
                              {(pair.loss_pct ?? 0) > 0 && (
                                <div className="text-[9px] text-rose-500">{pair.loss_pct}%</div>
                              )}
                            </div>
                          ) : pair?.status === 'unavailable' ? (
                            <span className="text-[11px] opacity-50">—</span>
                          ) : (
                            <span className="text-[11px]">超时</span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
