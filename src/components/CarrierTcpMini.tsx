import { memo } from 'react'
import { CARRIERS, CARRIER_TCP_CITY, CARRIER_TCP_WINDOW_MS, formatCarrierLatency, type CarrierTcpSeries } from '../utils/latency'
import { formatIcmpLoss, icmpLossBand, icmpLossPercent, icmpLossSegments, rollingIcmpLoss, type IcmpSeries } from '../utils/icmpLoss'

type Carrier = typeof CARRIERS[number]
type Panel = 'latency' | 'loss'

const icmpTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const SEGMENTS = 10
const INTERVAL = CARRIER_TCP_WINDOW_MS / SEGMENTS
const carrierColors: Record<Carrier, string> = { 联通: 'bg-rose-500', 电信: 'bg-blue-500', 移动: 'bg-emerald-500' }
const tones = {
  green: 'bg-emerald-500/75',
  lime: 'bg-lime-500/80',
  yellow: 'bg-amber-400',
  orange: 'bg-orange-400',
  red: 'bg-rose-400',
  // Failed probes and missing slots are drawn as solid red blocks instead of being left blank.
  gray: 'bg-rose-500/80 dark:bg-rose-400/80',
}

function latencyTone(value: number | null | undefined) {
  if (value == null) return tones.gray
  if (value < 100) return tones.green
  if (value < 200) return tones.yellow
  return value < 300 ? tones.orange : tones.red
}

export const CarrierTcpMini = memo(function CarrierTcpMini({ series, windowEnd, icmp, icmpWindowEnd }: { series?: CarrierTcpSeries; windowEnd: number; icmp?: IcmpSeries; icmpWindowEnd?: number }) {
  const end = windowEnd || Date.now()
  const start = end - CARRIER_TCP_WINDOW_MS
  const rows = CARRIERS.map(carrier => {
    const samples = series?.[carrier] ?? []
    const coverage = icmp?.[carrier]
    const lossEnd = icmpWindowEnd ?? end
    const latestLoss = rollingIcmpLoss(coverage, lossEnd)
    const latency = Array.from({ length: SEGMENTS }, (_, i) => {
      const oldest = start + i * INTERVAL
      const newest = oldest + INTERVAL
      return samples.filter(sample => sample.t > oldest && sample.t <= newest).at(-1)?.value
    })
    const loss = icmpLossSegments(coverage, lossEnd).map(({ t, counts }) => ({
      t,
      counts,
      rate: counts ? icmpLossPercent(counts) : undefined,
    }))
    return {
      carrier, latency, loss,
      latencyLabel: formatCarrierLatency(samples.at(-1)?.value),
      lossLabel: latestLoss ? icmpLossPercent(latestLoss).toFixed(1) + '%' : '—',
      lossTitle: '近 20 分钟 · ' + formatIcmpLoss(latestLoss),
      lossTrend: loss.map(({ rate }) => rate === undefined ? '缺测' : Number(rate.toFixed(1)) + '%').join('、'),
    }
  })

  return (
    <div className="grid grid-cols-2 gap-2">
      {(['latency', 'loss'] as const).map((panel: Panel) => {
        const isLatency = panel === 'latency'
        return (
          <section key={panel} aria-label={isLatency ? '三网延迟' : '三网丢包'}
                   className="min-w-0 rounded-xl bg-muted/75 px-2.5 py-2.5"
                   title={CARRIER_TCP_CITY + (isLatency
                     ? ' · 最近 20 分钟，每格 2 分钟，红色为探测失败或缺测。'
                     : ' · 百分比为近 20 分钟汇总。柱高表示每 2 分钟的丢包率，红色实心块为缺测。')}>
            <div className="mb-2 flex items-center justify-between gap-1">
              <h3 className="text-xs font-semibold text-foreground">{isLatency ? '延迟' : '丢包'}</h3>
              <span className="text-[10px] font-medium text-muted-foreground">{isLatency ? 'TCP' : 'ICMP · 20 分钟'}</span>
            </div>
            <div className="space-y-2">
              {rows.map(row => (
                <div key={row.carrier}>
                  <div className="mb-1 flex items-center justify-between gap-1 whitespace-nowrap text-[11px] leading-none">
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <span aria-hidden="true" className={'h-1.5 w-1.5 shrink-0 rounded-full ' + carrierColors[row.carrier]} />
                      {row.carrier}
                    </span>
                    <span className="font-semibold tabular-nums text-foreground" title={isLatency ? undefined : row.lossTitle}>
                      {isLatency ? row.latencyLabel : row.lossLabel}
                    </span>
                  </div>
                  <div role="img"
                       aria-label={row.carrier + (isLatency ? ' TCP 延迟趋势' : ' ICMP 丢包趋势，从早到晚：' + row.lossTrend)}
                       className="flex h-4 items-end gap-[2px]">
                    {isLatency ? row.latency.map((value, i) => (
                      <span key={i} title={formatCarrierLatency(value)} className={'min-w-0 h-1.5 flex-1 rounded-[2px] ' + latencyTone(value)} />
                    )) : row.loss.map(({ t, counts, rate }) => (
                      <span key={t} title={icmpTime.format(t) + ' · ' + formatIcmpLoss(counts)}
                            className={'min-w-0 flex-1 ' + (rate === undefined
                              ? 'h-1.5 rounded-[2px] ' + tones.gray
                              : 'rounded-t-[2px] ' + tones[icmpLossBand(counts)])}
                            style={rate === undefined ? undefined : { height: (2 + 14 * rate / 100) + 'px' }} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
})
