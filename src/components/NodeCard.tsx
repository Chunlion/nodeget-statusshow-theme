import { ArrowDown, ArrowUp, Clock, type LucideIcon } from 'lucide-react'
import { Badge } from './ui/badge'
import { Card } from './ui/card'
import { Progress } from './ui/progress'
import { Flag } from './Flag'
import { StatusDot } from './StatusDot'
import { CarrierTcpMini } from './CarrierTcpMini'
import { bytes, pct, relativeAge, uptime } from '../utils/format'
import { cpuLabel, deriveUsage, displayName, distroLogo, osLabel, virtLabel } from '../utils/derive'
import { cn, loadColor } from '../utils/cn'
import type { CarrierTcpSeries } from '../utils/latency'
import type { IcmpSeries } from '../utils/icmpLoss'
import type { Node } from '../types'
import type { ReactNode } from 'react'

export function NodeCard({ node, carrierTcp, carrierWindowEnd, icmp, icmpWindowEnd }: { node: Node; carrierTcp?: CarrierTcpSeries; carrierWindowEnd: number; icmp?: IcmpSeries; icmpWindowEnd?: number }) {
  const u = deriveUsage(node)
  const tags = Array.isArray(node.meta?.tags) ? node.meta.tags : []
  const os = osLabel(node)
  const logo = distroLogo(node)
  const virt = virtLabel(node)
  const cpu = cpuLabel(node)

  return (
      <a href={`#${encodeURIComponent(node.uuid)}`} className="block">
        <Card
            className={cn(
                'p-4 transition hover:border-primary/50 hover:shadow-md flex flex-col gap-3',
                !node.online && 'opacity-60',
            )}
        >
          <div className="flex items-center gap-2">
            <StatusDot online={node.online} />
            {logo && (
                <img src={logo} alt="" className="w-5 h-5 shrink-0 object-contain" loading="lazy" />
            )}
            <span className="font-semibold flex-1 min-w-0 truncate" title={displayName(node)}>
            {displayName(node)}
          </span>
            <Flag code={node.meta?.region} className="shrink-0" />
          </div>

          {(os || virt) && (
              <div className="font-mono text-xs text-muted-foreground truncate">
                {[os, virt].filter(Boolean).join(' · ')}
              </div>
          )}

          <div className="flex flex-col gap-2.5">
            <Metric label="CPU" value={u.cpu} sub={cpu || null} subTitle={cpu || undefined} />
            <Metric
                label="内存"
                value={u.mem}
                sub={u.memTotal ? `${bytes(u.memUsed)} / ${bytes(u.memTotal)}` : null}
            />
            <Metric
                label="磁盘"
                value={u.disk}
                sub={u.diskTotal ? `${bytes(u.diskUsed)} / ${bytes(u.diskTotal)}` : null}
            />
          </div>

          <div className="space-y-2 border-t border-dashed pt-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2 tabular-nums">
              <div aria-label="实时网速" className="min-w-0 rounded-xl bg-muted/75 px-2.5 py-2">
                <h3 className="mb-1 text-[11px] font-semibold text-muted-foreground">实时网速</h3>
                <div className="flex flex-col items-start gap-1 font-semibold">
                  <span className="text-emerald-700 dark:text-emerald-400"><Stat icon={ArrowUp} label="实时上传">{bytes(u.netOut || 0)}/s</Stat></span>
                  <span className="text-blue-700 dark:text-blue-400"><Stat icon={ArrowDown} label="实时下载">{bytes(u.netIn || 0)}/s</Stat></span>
                </div>
              </div>
              <div aria-label="累计流量" className="min-w-0 rounded-xl bg-muted/75 px-2.5 py-2">
                <h3 className="mb-1 text-[11px] font-semibold text-muted-foreground">累计流量</h3>
                <div className="flex flex-col items-start gap-1 font-semibold">
                  <span className="text-emerald-700 dark:text-emerald-400"><Stat icon={ArrowUp} label="累计上传">{trafficTotal(node.dynamic?.total_transmitted)}</Stat></span>
                  <span className="text-blue-700 dark:text-blue-400"><Stat icon={ArrowDown} label="累计下载">{trafficTotal(node.dynamic?.total_received)}</Stat></span>
                </div>
              </div>
            </div>
            <CarrierTcpMini series={carrierTcp} windowEnd={carrierWindowEnd} icmp={icmp} icmpWindowEnd={icmpWindowEnd} />
            <div className="flex items-center gap-3 text-muted-foreground tabular-nums">
              <Stat icon={Clock}>{uptime(u.uptime)}</Stat>
              <span className="ml-auto">{relativeAge(u.ts)}</span>
            </div>
          </div>

          {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tags.map(t => (
                    <Badge key={t} variant="outline" className="text-[10px]">
                      {t}
                    </Badge>
                ))}
              </div>
          )}
        </Card>
      </a>
  )
}

function trafficTotal(value?: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? bytes(value) : '—'
}

function Stat({ icon: Icon, children, label }: { icon: LucideIcon; children: ReactNode; label?: string }) {
  return (
      <span className="inline-flex items-center gap-1" aria-label={label} title={label}>
      <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
        {children}
    </span>
  )
}

function Metric({
                  label,
                  value,
                  sub,
                  subTitle,
                }: {
  label: string
  value: number | undefined
  sub?: string | null
  subTitle?: string
}) {
  return (
      <div className="min-w-0">
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">{label}</span>
          <span className="font-mono">{pct(value)}</span>
        </div>
        <Progress value={value} indicatorClassName={loadColor(value)} className="mt-1 h-1.5" />
        {sub && (
            <div
                className="font-mono text-[11px] text-muted-foreground mt-1 truncate"
                title={subTitle}
            >
              {sub}
            </div>
        )}
      </div>
  )
}
