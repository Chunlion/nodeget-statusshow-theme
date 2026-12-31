import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Globe2,
  Search,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import {
  siAnthropic,
  siApple,
  siDeepseek,
  siGithubcopilot,
  siGoogle,
  siGooglegemini,
  siInstagram,
  siMistralai,
  siNetflix,
  siPerplexity,
  siReddit,
  siSpotify,
  siSteam,
  siTiktok,
  siTwitch,
  siWikipedia,
  siX,
  siYoutube,
} from 'simple-icons'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Flag } from './Flag'
import type { Node } from '../types'
import { displayName } from '../utils/derive'
import { cn } from '../utils/cn'

type PlatformStatus = 'available' | 'limited' | 'unavailable' | 'unknown' | 'no_ipv6'
type PlatformGroup = 'ai' | 'streaming' | 'common'

interface SourceObservation {
  name: string
  available: boolean
  region?: string
  city?: string
  network_type?: string
  risk?: number | null
  proxy?: boolean | null
  abuse?: boolean | null
  threat?: boolean | null
  risk_flags?: Record<string, boolean | null>
  organization?: string
  asn?: string
  native?: boolean | null
  purity_score?: number | null
  purity_grade?: string | null
  origin_label?: string | null
  usage_label?: string | null
  usage_type?: string
  company_type?: string
  risk_label?: string
  risk_percent?: number | null
  abuse_confidence_score?: number | null
  total_reports?: number | null
  blocklist_count?: number | null
  proxy_type?: string
}

interface PlatformHistory {
  status: PlatformStatus
  at?: string
}

interface PlatformRow {
  id: string
  name: string
  group: PlatformGroup
  subtitle?: string
  status: PlatformStatus
  region?: string
  note?: string
  history?: PlatformHistory[]
}

interface IpQualityNode {
  node_key: string
  name: string
  region: string
  masked_ip?: string
  ip_version?: number
  identity?: {
    asn?: string
    organization?: string
    city?: string
    network_type?: string
    native?: boolean | null
    broadcast?: boolean
    sources?: SourceObservation[]
    consensus?: {
      available_sources?: number
      geo_consistent_count?: number
      hosting_count?: number
      isp_count?: number
      summary?: string
    }
  }
  risk?: {
    score?: number | null
    level?: 'low' | 'medium' | 'high'
    source_count?: number
    proxy?: boolean | null
    abuse?: boolean | null
    threat?: boolean | null
    abuse_confidence_score?: number | null
    total_reports?: number | null
    threat_blocklists?: number | null
  }
  cleanip?: {
    available?: boolean
    score?: number | null
    grade?: string | null
    origin_label?: string | null
    usage_label?: string | null
    risk?: Record<string, boolean | null>
  }
  dnsbl?: {
    total?: number
    passed?: number
    listed?: number
    available?: number
    lists?: { name: string; listed?: boolean; available?: boolean }[]
  }
  platforms?: PlatformRow[]
  stacks?: {
    ipv4?: IpQualityNode | null
    ipv6?: IpQualityNode | null
  }
  active_stack?: 'ipv4' | 'ipv6'
  ipv4?: boolean
  ipv6?: boolean
  updated_at?: string
  stale?: boolean
}

interface IpQualitySnapshot {
  schema?: number
  updated_at?: string
  stale?: boolean
  nodes?: IpQualityNode[]
}

interface Props {
  node: Node
}

const GROUPS: { key: 'all' | PlatformGroup; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'ai', label: 'AI 服务' },
  { key: 'streaming', label: '流媒体' },
  { key: 'common', label: '常用与风控' },
]

const STATUS_FILTERS: { key: 'all' | PlatformStatus; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'available', label: '可用' },
  { key: 'limited', label: '受限' },
  { key: 'unavailable', label: '不可用' },
]

type BrandIconDefinition = {
  path?: string
  paths?: string[]
  strokePaths?: string[]
  hex: string
  fillRule?: 'nonzero' | 'evenodd'
}

const customBrand = (definition: BrandIconDefinition) => definition

// simple-icons does not currently export direct marks for OpenAI, Grok, Disney+
// or Prime Video. These compact local paths keep those four marks self-contained.
const PLATFORM_BRANDS: Record<string, BrandIconDefinition> = {
  chatgpt: customBrand({
    hex: '10A37F',
    path: 'M12 3.2 16 5.5v4.6l4 2.3v4.6L16 19.3 12 21l-4-1.7-4-2.3v-4.6l4-2.3V5.5zm0 2.4-2 1.1v4.6l2 1.2 2-1.2V6.7zm-6 7.3v2.7l2 1.1 2-1.1v-2.3l-2-1.1zm12 0-2 1.1v2.3l2 1.1 2-1.1v-2.7z',
    fillRule: 'evenodd',
  }),
  claude: siAnthropic,
  gemini: siGooglegemini,
  grok: customBrand({
    hex: '000000',
    path: 'M4 4h3.8l4.2 5 4.2-5H20l-6.1 7 6.1 7h-3.8l-4.2-5-4.2 5H4l6.1-7z',
  }),
  copilot: siGithubcopilot,
  perplexity: siPerplexity,
  deepseek: siDeepseek,
  mistral: siMistralai,
  netflix: siNetflix,
  youtube: siYoutube,
  disney: customBrand({
    hex: '113CCF',
    path: 'M4 19h16v2H4zm2-2v-6h3V8h2v3h2V7h2v4h3v6h-2v-4h-2v4h-2v-4h-2v4zM11 5h2v2h-2z',
  }),
  tiktok: siTiktok,
  spotify: siSpotify,
  prime: customBrand({
    hex: '00A8E1',
    paths: ['M5 5h3.5l4 4 4-4H20l-6.2 7L20 19h-3.5l-4-4-4 4H5l6.2-7z'],
    strokePaths: ['M5.2 19.1c4.1 1.9 9.3 1.6 13.6-.9'],
  }),
  twitch: siTwitch,
  google: siGoogle,
  reddit: siReddit,
  x: siX,
  instagram: siInstagram,
  steam: siSteam,
  apple: siApple,
  wikipedia: siWikipedia,
}

const DARK_BRAND_IDS = new Set(['chatgpt', 'claude', 'copilot', 'grok', 'x', 'tiktok', 'steam', 'apple', 'wikipedia'])

function BrandIcon({ id, name }: { id: string; name: string }) {
  const definition = PLATFORM_BRANDS[id] || { hex: '64748B', path: 'M5 5h14v14H5z' }
  const paths = definition.paths || (definition.path ? [definition.path] : [])
  const useForeground = DARK_BRAND_IDS.has(id)
  return (
    <div
      data-platform-brand={id}
      title={`${name} 品牌图标`}
      aria-label={`${name} 品牌图标`}
      className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border/60', useForeground && 'text-foreground')}
      style={{ backgroundColor: `#${definition.hex}1A` }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="h-4 w-4" style={useForeground ? undefined : { color: `#${definition.hex}` }}>
        {paths.map(path => <path key={path} d={path} fill="currentColor" fillRule={definition.fillRule} />)}
        {definition.strokePaths?.map(path => <path key={path} d={path} fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />)}
      </svg>
    </div>
  )
}

function statusLabel(status: PlatformStatus) {
  if (status === 'available') return '可用'
  if (status === 'limited') return '受限'
  if (status === 'unavailable') return '不可用'
  if (status === 'no_ipv6') return '仅 IPv4'
  return '待测'
}

function statusClass(status: PlatformStatus) {
  if (status === 'available') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
  if (status === 'limited') return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
  if (status === 'unavailable') return 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
  if (status === 'no_ipv6') return 'border-border/60 bg-muted/50 text-muted-foreground'
  return 'border-border/70 bg-muted/50 text-muted-foreground'
}

function networkLabel(value?: string) {
  if (value === 'hosting') return '机房托管'
  if (value === 'isp') return '家宽 ISP'
  if (value === 'business') return '政企商宽'
  return '待确认'
}

function regionText(code?: string) {
  const map: Record<string, string> = { HK: '香港', JP: '日本', US: '美国', DE: '德国', ES: '西班牙', FI: '芬兰', SE: '瑞典' }
  return map[code || ''] || (code ? '其他地区' : '未知地区')
}

async function nodeKey(uuid: string) {
  if (!globalThis.crypto?.subtle) return ''
  const bytes = new TextEncoder().encode(uuid)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('').slice(0, 20)
}

function LoadingSkeleton() {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-[340px_minmax(0,1fr)] gap-5 animate-pulse">
      <div className="space-y-4">
        {Array.from({ length: 3 }, (_, index) => <div key={index} className="card-soft h-44 rounded-xl border border-border/60 bg-card" />)}
      </div>
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {Array.from({ length: 3 }, (_, index) => <div key={index} className="card-soft h-28 rounded-xl border border-border/60 bg-card" />)}
        </div>
        <div className="card-soft h-64 rounded-xl border border-border/60 bg-card" />
        <div className="card-soft h-[500px] rounded-xl border border-border/60 bg-card" />
      </div>
    </div>
  )
}

function StateRow({ label, value, text }: { label: string; value?: boolean | null; text?: string }) {
  const known = typeof value === 'boolean'
  return (
    <div className="flex items-center justify-between border-t border-border/50 py-2.5 text-[13px]">
      <span className="text-muted-foreground">{label}</span>
      <span className="inline-flex items-center gap-1.5">
        <span className={cn('h-2 w-2 rounded-full', !known ? 'bg-muted-foreground/50' : value ? 'bg-rose-500' : 'bg-emerald-500')} />
        <span>{text || (!known ? '待补齐' : value ? '已检出' : '未检出')}</span>
      </span>
    </div>
  )
}

function IdentityCard({ data }: { data: IpQualityNode }) {
  const identity = data.identity
  const native = identity?.native
  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium"><Globe2 className="h-4 w-4 text-primary" />IP 身份</div>
        <Flag code={data.region} />
      </div>
      <div className="flex items-center gap-2.5 min-w-0">
        <Flag code={data.region} className="h-4 w-6 rounded-sm" />
        <span className="truncate font-medium">{data.name}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm tabular-nums">
        <span className="rounded-md border border-border/60 bg-muted/40 px-2 py-1 font-mono">{data.masked_ip || '未采集'}</span>
        <Badge variant="outline">IPv{data.ip_version || 4}</Badge>
      </div>
      <div className="mt-4 space-y-1.5 text-[13px]">
        <div className="flex items-center justify-between gap-3"><span className="text-muted-foreground">起源 ASN</span><span className="truncate font-mono">{identity?.asn || '—'}</span></div>
        <div className="flex items-center justify-between gap-3"><span className="text-muted-foreground">组织</span><span className="truncate text-right">{identity?.organization || '—'}</span></div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Badge variant="outline" className="border-primary/30 bg-primary/5">{networkLabel(identity?.network_type)}</Badge>
        <Badge variant="outline" className={native === false ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}>
          {native === false ? '广播 IP' : native === true ? '原生 IP' : '归属待确认'}
        </Badge>
      </div>
    </Card>
  )
}

function purityGradeClass(grade?: string | null) {
  if (grade === 'A+' || grade === 'A') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
  if (grade === 'B') return 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
  if (grade === 'C') return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
  if (grade === 'D' || grade === 'F') return 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
  return 'border-border/70 bg-muted/50 text-muted-foreground'
}

function riskScoreLabel(score?: number | null) {
  return score == null ? '—' : `${score}/100`
}

function riskBarClass(score: number) {
  if (score >= 70) return 'bg-rose-500'
  if (score >= 40) return 'bg-amber-500'
  return 'bg-emerald-500'
}

function PurityCard({ data }: { data: IpQualityNode }) {
  const cleanip = data.cleanip || {}
  const risk = data.risk || {}
  const riskSources = (data.identity?.sources || []).filter(source => ['AbuseIPDB', 'IPQuery'].includes(source.name) && source.risk != null)
  const score = cleanip.score == null ? null : Math.max(0, Math.min(100, Number(cleanip.score)))
  const grade = cleanip.grade || (score == null ? null : score >= 91 ? 'A+' : score >= 81 ? 'A' : score >= 66 ? 'B' : score >= 46 ? 'C' : score >= 21 ? 'D' : 'F')
  const proxyText = risk.proxy === true ? '已检出' : risk.proxy === false ? '未检出' : '待补齐'
  const abuseText = risk.abuse_confidence_score != null || risk.total_reports != null
    ? risk.abuse_confidence_score === 0 && (risk.total_reports || 0) === 0
      ? '未检出 · 0 举报'
      : `分值 ${risk.abuse_confidence_score != null ? risk.abuse_confidence_score : '待补齐'} · ${risk.total_reports != null ? risk.total_reports : '举报数待补齐'}${risk.total_reports != null ? ' 次举报' : ''}`
    : risk.abuse === true ? '已检出' : risk.abuse === false ? '未检出 · 0 举报' : '待补齐'
  const threatText = risk.threat === true
    ? `已检出${risk.threat_blocklists != null ? ` · 命中 ${risk.threat_blocklists} 项` : ''}`
    : risk.threat === false ? '未检出' : '待补齐'
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="h-4 w-4 text-primary" />IP 纯净度评分</div>
        <Badge variant="outline" className={cn('font-semibold', purityGradeClass(grade))}>{grade || '待测'}</Badge>
      </div>
      <div className="mt-4 flex items-end gap-2">
        <span className={cn('text-4xl font-semibold leading-none tabular-nums', grade === 'A+' || grade === 'A' ? 'text-emerald-600 dark:text-emerald-300' : grade === 'B' ? 'text-sky-600 dark:text-sky-300' : grade === 'C' ? 'text-amber-600 dark:text-amber-300' : grade === 'D' || grade === 'F' ? 'text-rose-600 dark:text-rose-300' : 'text-muted-foreground')}>{score == null ? '—' : score}</span>
        <span className="pb-0.5 text-sm text-muted-foreground">/ 100</span>
        <span className="ml-auto text-right text-xs text-muted-foreground tabular-nums">{risk.score == null ? '风险分 —' : `风险分 ${risk.score}/100`}<br />{risk.source_count || 0} 源交叉评估</span>
      </div>
      <div className="mt-4 h-1.5 rounded-full bg-muted overflow-hidden">
        <div className={cn('h-full rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-500 transition-all')} style={{ width: `${score == null ? 0 : score}%` }} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Badge variant="outline" className="border-primary/30 bg-primary/5">{cleanip.origin_label || '原生 / 广播待确认'}</Badge>
        <Badge variant="outline" className="border-primary/30 bg-primary/5">{cleanip.usage_label || '用途待确认'}</Badge>
      </div>
      <div className="mt-2 space-y-0">
        <StateRow label="代理 / VPN 识别" value={risk.proxy} text={proxyText} />
        <StateRow label="滥用记录" value={risk.abuse} text={abuseText} />
        <StateRow label="威胁情报" value={risk.threat} text={threatText} />
      </div>
      <div className="mt-3 border-t border-border/50 pt-3">
        <div className="mb-2 text-[11px] font-medium text-muted-foreground">多库风险评分</div>
        <div className="space-y-2">
          {riskSources.length ? riskSources.map(source => {
            const value = Math.max(0, Math.min(100, Number(source.risk)))
            return <div key={source.name} className="flex items-center gap-2 text-[11px]"><span className="w-16 shrink-0 truncate text-muted-foreground">{source.name}</span><div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full transition-all', riskBarClass(value))} style={{ width: `${value}%` }} /></div><span className="w-10 shrink-0 text-right font-mono tabular-nums">{value}/100</span></div>
          }) : <div className="text-[11px] text-muted-foreground">风险源正在更新</div>}
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-3 text-[11px] text-muted-foreground"><span>DNSBL 黑名单</span><span className={cn('font-medium tabular-nums', (data.dnsbl?.listed || 0) > 0 ? 'text-rose-600 dark:text-rose-300' : 'text-emerald-600 dark:text-emerald-300')}>{data.dnsbl?.listed || 0}/{data.dnsbl?.total || '—'} 命中</span></div>
      <div className="mt-3 border-t border-border/50 pt-3 text-[11px] text-muted-foreground">数据来源：CleanIP.io + 多源交叉验证</div>
    </Card>
  )
}

function DnsblCard({ data }: { data: IpQualityNode }) {
  const dnsbl = data.dnsbl || {}
  const total = Number(dnsbl.total) || 6
  const passed = Number(dnsbl.passed) || 0
  const listed = Number(dnsbl.listed) || 0
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium"><ShieldAlert className="h-4 w-4 text-primary" />公开黑名单核验</div>
        <Badge variant="outline" className={listed ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}>
          {listed ? `${listed} 个命中` : `${passed}/${total} 通过`}
        </Badge>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {(dnsbl.lists || []).map(list => (
          <div key={list.name} title={list.available === false ? '本次查询不可用' : list.listed ? '发现命中' : '未发现命中'} className="flex min-w-0 items-center gap-2 rounded-lg border border-border/50 bg-muted/40 px-2.5 py-2 text-xs">
            <span className={cn('h-2 w-2 shrink-0 rounded-full', list.available === false ? 'bg-muted-foreground/50' : list.listed ? 'bg-rose-500' : 'bg-emerald-500')} />
            <span className="truncate">{list.name}</span>
          </div>
        ))}
      </div>
      {!dnsbl.lists?.length && <div className="mt-3 text-xs text-muted-foreground">等待 DNSBL 结果</div>}
    </Card>
  )
}

function OverviewCard({ title, value, detail, progress, delta }: { title: string; value: string; detail: string; progress?: number; delta?: number }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-muted-foreground">{title}</div>
      <div className="mt-2 flex items-end gap-2"><span className="text-2xl font-semibold tabular-nums">{value}</span>{delta != null && delta !== 0 && <span className={cn('text-xs tabular-nums', delta > 0 ? 'text-emerald-600 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300')}>{delta > 0 ? `+${delta}` : delta}</span>}</div>
      <div className="mt-1 truncate text-xs text-muted-foreground">{detail}</div>
      {progress != null && <div className="mt-3 h-1 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} /></div>}
    </Card>
  )
}

const AUTHORITY_SOURCES = ['CleanIP', 'AbuseIPDB', 'ipdata', 'IP2Location', 'IPQuery', 'IPinfo']

function displaySourceType(source: SourceObservation, field: 'usage' | 'company') {
  const value = field === 'usage' ? source.usage_type : source.company_type
  if (value) return value
  if (field === 'company' && source.name === 'CleanIP') return source.origin_label || '—'
  const fallback = networkLabel(source.network_type)
  return fallback === '待确认' ? '—' : fallback
}

function MiniRiskBar({ value }: { value?: number | null }) {
  if (value == null) return <span className="text-muted-foreground">—</span>
  const score = Math.max(0, Math.min(100, Number(value)))
  return <span className="inline-flex min-w-[118px] items-center gap-2"><span className="h-1.5 w-14 overflow-hidden rounded-full bg-muted"><span className={cn('block h-full rounded-full', riskBarClass(score))} style={{ width: `${score}%` }} /></span><span className="font-mono tabular-nums">{score}/100</span></span>
}

function SourceMetric({ source }: { source: SourceObservation }) {
  if (!source.available) return <span className="text-muted-foreground">—</span>
  if (source.name === 'CleanIP') {
    return source.purity_score != null
      ? <Badge variant="outline" className={cn('whitespace-nowrap', purityGradeClass(source.purity_grade))}>纯净度 {source.purity_score}{source.purity_grade ? ` · ${source.purity_grade}` : ''}</Badge>
      : <span className="text-muted-foreground">—</span>
  }
  if (source.name === 'AbuseIPDB') {
    return <span className="inline-flex flex-wrap items-center gap-2"><MiniRiskBar value={source.abuse_confidence_score ?? source.risk} /><span className="whitespace-nowrap text-xs">{source.total_reports ?? 0} 举报</span></span>
  }
  if (source.name === 'ipdata') {
    return source.threat === true
      ? <Badge variant="outline" className="border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300">命中 {source.blocklist_count ?? 0} 项</Badge>
      : source.threat === false
        ? <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">无威胁</Badge>
        : <span className="text-muted-foreground">—</span>
  }
  if (source.name === 'ipapi.is' || source.name === 'IPQuery') return <MiniRiskBar value={source.risk} />
  return source.proxy === true
    ? <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300">代理</Badge>
    : source.proxy === false
      ? <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">正常</Badge>
      : <span className="text-muted-foreground">—</span>
}

function SourceCompare({ data }: { data: IpQualityNode }) {
  const sources = data.identity?.sources || []
  const sourceRows = AUTHORITY_SOURCES.map(name => sources.find(source => source.name === name) || { name, available: false })
  const consensus = data.identity?.consensus
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium"><Database className="h-4 w-4 text-primary" />多源数据库属性对标</div>
        <Badge variant="outline" className="max-w-full truncate border-primary/30 bg-primary/5">{consensus?.summary || '等待跨库共识'}</Badge>
      </div>
      <div className="mt-4 overflow-x-auto rounded-lg border border-border/50">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr><th className="px-3 py-2.5 font-medium">数据库</th><th className="px-3 py-2.5 font-medium">地区 / 城市</th><th className="px-3 py-2.5 font-medium">使用类型</th><th className="px-3 py-2.5 font-medium">归属类型</th><th className="px-3 py-2.5 font-medium">评分 / 状态</th></tr>
          </thead>
          <tbody>
            {sourceRows.map(source => (
              <tr key={source.name} className="border-t border-border/50 align-middle">
                <td className="whitespace-nowrap px-3 py-2.5 font-medium">{source.name}</td>
                <td className="px-3 py-2.5 text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    {source.region && <Flag code={source.region} className="h-3.5 w-5 rounded-[2px]" />}
                    <span>{[source.region ? regionText(source.region) : '', source.city].filter(Boolean).join(' · ') || '—'}</span>
                  </span>
                </td>
                <td className="px-3 py-2.5 text-muted-foreground">{displaySourceType(source, 'usage')}</td>
                <td className="px-3 py-2.5 text-muted-foreground">{displaySourceType(source, 'company')}</td>
                <td className="px-3 py-2.5"><SourceMetric source={source} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function HistoryBars({ row }: { row: PlatformRow }) {
  const history = (row.history || []).slice(-6)
  return (
    <div className="flex items-end gap-0.5" aria-label="最近六次检测">
      {Array.from({ length: 6 }, (_, index) => {
        const item = history[index - (6 - history.length)]
        return <span key={index} title={item ? `${item.at || '历史'} · ${statusLabel(item.status)}` : '暂无历史'} className={cn('h-3 w-1 rounded-full', item?.status === 'available' ? 'bg-emerald-500' : item?.status === 'limited' ? 'bg-amber-500' : item?.status === 'unavailable' ? 'bg-rose-500' : 'bg-muted-foreground/30')} />
      })}
    </div>
  )
}

function PlatformCard({ row, nodeRegion }: { row: PlatformRow; nodeRegion?: string }) {
  const crossRegion = Boolean(row.region && nodeRegion && row.region !== nodeRegion)
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-lg border border-border/50 bg-muted/30 p-3">
      <BrandIcon id={row.id} name={row.name} />
      <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{row.name}</div><div className="truncate text-xs text-muted-foreground">{row.subtitle || row.note || '平台检测'}</div></div>
      <div className="hidden shrink-0 items-center gap-1.5 sm:flex">{row.region && <Flag code={row.region} className="h-3 w-5 rounded-sm" />}<span className="text-xs text-muted-foreground">{row.region ? regionText(row.region) : ''}</span>{crossRegion && <span title={`平台地区 ${row.region} 与节点归属 ${nodeRegion} 不同`} className="rounded-full border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-700 dark:text-sky-300">跨区</span>}</div>
      <div className="flex shrink-0 flex-col items-end gap-1.5"><span className={cn('rounded-full border px-2 py-0.5 text-[11px] font-medium', statusClass(row.status))}>{statusLabel(row.status)}{row.status === 'limited' && row.note ? ` · ${row.note}` : ''}</span><HistoryBars row={row} /></div>
    </div>
  )
}

function Platforms({ data, onCopy }: { data: IpQualityNode; onCopy: (text: string) => void }) {
  const [group, setGroup] = useState<'all' | PlatformGroup>('all')
  const [status, setStatus] = useState<'all' | PlatformStatus>('all')
  const [query, setQuery] = useState('')
  const rows = data.platforms || []
  const filtered = rows.filter(row => (group === 'all' || row.group === group) && (status === 'all' || row.status === status) && `${row.name} ${row.subtitle || ''} ${row.note || ''}`.toLowerCase().includes(query.trim().toLowerCase()))
  const grouped = (['ai', 'streaming', 'common'] as PlatformGroup[]).map(key => ({ key, rows: filtered.filter(row => row.group === key) })).filter(item => item.rows.length)
  const label: Record<PlatformGroup, string> = { ai: 'AI 服务', streaming: '流媒体', common: '常用与风控' }
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="text-sm font-medium">平台解锁检测</div><Button variant="outline" size="sm" onClick={() => onCopy(makeSummary(data))}><Copy className="h-3.5 w-3.5" />复制摘要</Button></div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-0.5 rounded-full bg-muted/50 p-0.5" role="group" aria-label="平台分组">
          {GROUPS.map(item => <button key={item.key} type="button" aria-pressed={group === item.key} onClick={() => setGroup(item.key)} className={cn('rounded-full px-3 py-1.5 text-xs transition-colors', group === item.key ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{item.label}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-0.5 rounded-full bg-muted/50 p-0.5" role="group" aria-label="平台状态">
          {STATUS_FILTERS.map(item => <button key={item.key} type="button" aria-pressed={status === item.key} onClick={() => setStatus(item.key)} className={cn('rounded-full px-2.5 py-1.5 text-xs transition-colors', status === item.key ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{item.label}</button>)}
        </div>
        <label className="relative ml-auto min-w-[170px] flex-1 sm:max-w-[220px]"><Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索平台" className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-2 text-xs outline-none focus:ring-2 focus:ring-ring" /></label>
      </div>
      <div className="mt-5 space-y-5">
        {grouped.map(item => <section key={item.key}><div className="mb-2 text-xs font-medium text-muted-foreground">{label[item.key]}</div><div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">{item.rows.map(row => <PlatformCard key={row.id} row={row} nodeRegion={data.region} />)}</div></section>)}
        {!grouped.length && <div className="rounded-lg border border-dashed border-border/70 py-10 text-center text-sm text-muted-foreground">没有符合筛选条件的平台</div>}
      </div>
    </Card>
  )
}

function makeSummary(data: IpQualityNode) {
  const rows = data.platforms || []
  const lines = [`${data.name} · IP 与解锁`, `IP ${data.masked_ip || '未采集'} · ${regionText(data.region)}`]
  for (const group of ['ai', 'streaming', 'common'] as PlatformGroup[]) {
    const list = rows.filter(row => row.group === group).map(row => `${row.name} ${statusLabel(row.status)}${row.note ? `（${row.note}）` : ''}`)
    if (list.length) lines.push(`${group === 'ai' ? 'AI 服务' : group === 'streaming' ? '流媒体' : '常用与风控'}：${list.join('，')}`)
  }
  return lines.join('\n')
}

function ErrorState({ text }: { text: string }) {
  return <Card className="p-8 text-center"><TriangleAlert className="mx-auto h-6 w-6 text-amber-500" /><div className="mt-3 text-sm font-medium">IP 与解锁数据暂不可用</div><div className="mt-1 text-xs text-muted-foreground">{text}</div></Card>
}

export function NodeIpQuality({ node }: Props) {
  const [snapshot, setSnapshot] = useState<IpQualitySnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [activeStack, setActiveStack] = useState<'ipv4' | 'ipv6'>('ipv4')

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    const path = `${import.meta.env.BASE_URL}ip-quality.json`
    fetch(path, { cache: 'no-store', signal: controller.signal })
      .then(response => {
        const contentType = response.headers.get('content-type') || ''
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        if (!contentType.toLowerCase().includes('application/json')) throw new Error('响应类型不是 JSON')
        return response.json() as Promise<IpQualitySnapshot>
      })
      .then(value => setSnapshot(value))
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '加载失败') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [node.uuid])

  const [key, setKey] = useState('')
  useEffect(() => { let active = true; void nodeKey(node.uuid).then(value => { if (active) setKey(value) }); return () => { active = false } }, [node.uuid])

  const baseData = useMemo(() => {
    const rows = snapshot?.nodes || []
    return rows.find(row => row.node_key === key) || rows.find(row => row.name === displayName(node) && row.region === node.meta?.region?.toUpperCase())
  }, [snapshot, key, node])

  const stackViews = useMemo(() => ({
    ipv4: baseData?.stacks?.ipv4 || (baseData?.active_stack === 'ipv6' ? null : baseData || null),
    ipv6: baseData?.stacks?.ipv6 || (baseData?.active_stack === 'ipv6' ? baseData : null),
  }), [baseData])

  const selectedStack = stackViews[activeStack] ? activeStack : stackViews.ipv4 ? 'ipv4' : 'ipv6'
  const data = stackViews[selectedStack] || stackViews.ipv4 || stackViews.ipv6

  const platformSummary = useMemo(() => {
    const rows = data?.platforms || []
    const available = rows.filter(row => row.status === 'available').length
    const ai = rows.filter(row => row.group === 'ai')
    const streaming = rows.filter(row => row.group === 'streaming')
    const count = (items: PlatformRow[]) => items.filter(row => row.status === 'available').length
    return { available, total: rows.length, ai, streaming, aiCount: count(ai), streamingCount: count(streaming) }
  }, [data])

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1600) } catch { setCopied(false) }
  }

  if (loading) return <LoadingSkeleton />
  if (error) return <ErrorState text={error} />
  if (!data) return <ErrorState text="该探针尚未进入 IP 质量采集清单，稍后会自动同步。" />

  const updated = data.updated_at ? new Date(data.updated_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—'
  const stackButton = (stack: 'ipv4' | 'ipv6', label: string, value: IpQualityNode | null | undefined) => {
    const disabled = !value
    return <button type="button" disabled={disabled} onClick={() => setActiveStack(stack)} aria-pressed={selectedStack === stack} className={cn('rounded-full px-3 py-1.5 text-xs transition-colors', disabled ? 'cursor-not-allowed text-muted-foreground/50' : selectedStack === stack ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}><span className="font-medium">{label}</span><span className="ml-1.5 font-mono text-[11px]">{value?.masked_ip || (disabled ? '无 IPv6' : '待采集')}</span></button>
  }
  const delta = 0
  return (
    <div className="mx-auto w-full max-w-7xl px-0 py-1">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-lg font-semibold">IP 与解锁</h2><p className="mt-1 text-xs text-muted-foreground">多源身份、风险情报与探针出口平台检测</p></div>
        <div className="flex flex-wrap items-center gap-2"><div className="flex items-center gap-1 rounded-full border border-border/60 bg-muted/40 p-0.5" role="group" aria-label="IP 协议栈">{stackButton('ipv4', 'IPv4', stackViews.ipv4)}{stackButton('ipv6', 'IPv6', stackViews.ipv6)}</div><span className="hidden text-[11px] text-muted-foreground sm:inline">{data.identity?.asn || 'ASN —'} · {regionText(data.region)}</span></div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">{data.stale && <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300">沿用旧快照</Badge>}<span>北京时间 {updated}</span></div>
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[340px_minmax(0,1fr)]">
        <aside className="space-y-4 self-start xl:sticky xl:top-20"><IdentityCard data={data} /><PurityCard data={data} /><DnsblCard data={data} /></aside>
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <OverviewCard title="全平台可用" value={`${platformSummary.available} / ${platformSummary.total}`} detail="当前出口检测结果" progress={platformSummary.total ? platformSummary.available / platformSummary.total * 100 : 0} />
            <OverviewCard title="AI 核心可用" value={`${platformSummary.aiCount} / ${platformSummary.ai.length || 8}`} detail={platformSummary.ai.filter(row => row.status !== 'available').map(row => row.name).slice(0, 2).join('、') || '核心服务状态良好'} progress={platformSummary.ai.length ? platformSummary.aiCount / platformSummary.ai.length * 100 : 0} />
            <OverviewCard title="流媒体可用" value={`${platformSummary.streamingCount} / ${platformSummary.streaming.length || 7}`} detail={delta === 0 ? '较上次无变化' : '较上次变化'} progress={platformSummary.streaming.length ? platformSummary.streamingCount / platformSummary.streaming.length * 100 : 0} delta={delta} />
          </div>
          <SourceCompare data={data} />
          <Platforms data={data} onCopy={text => void copy(text)} />
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />可用 <span className="ml-2 inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-500" />受限</span><span className="ml-2 inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-500" />不可用</span></span><span>{copied ? '已复制' : `数据源 ${data.identity?.consensus?.available_sources || 0}/${data.identity?.sources?.length || 7} · 风险分 ${riskScoreLabel(data.risk?.score)}`}</span></div>
        </div>
      </div>
    </div>
  )
}
