import { useEffect, useMemo, useState } from 'react'
import {
  Rows3,
  X,
} from 'lucide-react'
import { Flag } from './Flag'
import type { BgpHost, BgpIx, BgpPath, BgpPathHop } from '../types'

type MindMode = 'single' | 'fleet'
type Tone = 'root' | 'retn' | 'core' | 'cn' | 'neutral' | 'ix'

interface MindNode {
  id: string
  label: string
  asn?: number
  role: string
  column: number
  x: number
  y: number
  width: number
  height: number
  tone: Tone
  detail: string
  regionCode?: string
  weight?: number
  hostNames?: string[]
  ixNames?: string[]
  onHost?: string
  isMoreIx?: boolean
}

interface MindLink {
  id: string
  source: string
  target: string
  weight: number
  dashed?: boolean
  label?: string
}

interface Layout {
  nodes: MindNode[]
  links: MindLink[]
  width: number
  height: number
}

const NODE_WIDTH = 174
const NODE_HEIGHT = 54
const ROW_GAP = 20
const COL_GAP = 66
const MAX_IX = 4
const CORE_ASNS: Record<number, string> = {
  9002: 'RETN', 2914: 'NTT', 1299: 'Arelion', 174: 'Cogent', 3491: 'PCCW',
  3257: 'GTT', 3356: 'Lumen', 6939: 'HE', 6453: 'Tata',
  4809: '中国三网', 4837: '中国三网', 58453: '中国三网', 9808: '中国三网', 56040: '中国三网',
}
const CORE_NAMES = ['retn', 'ntt', 'arelion', 'telia', 'cogent', 'pccw', 'gtt', 'lumen', 'centurylink', 'hurricane electric', 'tata', 'akari']
const CHINA_ASNS = new Set([4134, 4809, 4837, 58453, 9808, 9929, 56040])
const CLEAN_AS_NAMES: Record<number, string> = {
  9002: 'RETN', 1299: 'Arelion', 6939: 'Hurricane Electric', 3491: 'PCCW Global',
  2914: 'NTT', 174: 'Cogent', 3257: 'GTT', 3356: 'Lumen', 6453: 'Tata',
  4637: 'Telstra', 701: 'Verizon', 6461: 'Zayo', 58453: 'China Mobile (CMI)',
  4809: 'China Telecom CN2', 4134: 'ChinaNet (163)', 9929: 'China Unicom 9929',
  4837: 'China Unicom 4837', 983: 'Akari Networks', 138997: 'Eons Data',
  29119: 'Aire Networks', 3920: 'PUSHPKT', 197213: '91TELECOM',
  142433: 'DATAWAVE', 150670: 'WLX', 198454: 'SISTEC', 206116: 'Gate Comm',
  16086: 'DNA Oyj', 45102: 'Alibaba Cloud', 15169: 'Google', 16509: 'Amazon AWS',
}

function toneFor(asn: number | undefined, name: string, ix = false): Tone {
  if (ix) return 'ix'
  const text = `${asn || ''} ${name}`.toLowerCase()
  if (asn === 9002 || text.includes('retn')) return 'retn'
  if ((asn && CORE_ASNS[asn] && CORE_ASNS[asn] !== '中国三网') || CORE_NAMES.some(value => text.includes(value))) return 'core'
  if ((asn !== undefined && CHINA_ASNS.has(asn)) || /china|chinanet|unicom|cn2|cmi|中国|联通|移动|电信/.test(text)) return 'cn'
  return 'neutral'
}

function toneStyle(tone: Tone) {
  const fill = 'hsl(var(--card))'
  if (tone === 'root') return { fill, stroke: 'hsl(var(--primary) / .65)', dot: 'hsl(var(--primary))' }
  if (tone === 'retn') return { fill, stroke: 'hsl(160 84% 39% / .55)', dot: 'hsl(160 84% 39%)' }
  if (tone === 'core') return { fill, stroke: 'hsl(199 89% 48% / .48)', dot: 'hsl(199 89% 48%)' }
  if (tone === 'cn') return { fill, stroke: 'hsl(38 92% 50% / .52)', dot: 'hsl(38 92% 50%)' }
  if (tone === 'ix') return { fill, stroke: 'hsl(var(--border))', dot: 'hsl(var(--muted-foreground))' }
  return { fill, stroke: 'hsl(var(--border) / .85)', dot: 'hsl(var(--muted-foreground))' }
}

function cleanAsName(asn: number | undefined, rawName: string) {
  const mapped = asn === undefined ? undefined : CLEAN_AS_NAMES[asn]
  if (mapped) return mapped
  const raw = rawName || (asn === undefined ? '未知网络' : `AS${asn}`)
  const lowerRaw = raw.toLowerCase()
  if (lowerRaw.includes('artruby')) return 'Artruby'
  if (lowerRaw.includes('telxius')) return 'Telxius'
  const cleaned = raw
    .replace(/^[A-Z0-9][A-Z0-9_-]*\s*-\s*/i, '')
    .replace(/\s*(?:[-–—,]\s*)?(?:Limited|Ltd\.?|LLC|Inc\.?|Incorporated|Corporation|Company|Corp\.?|Pte\.?|S\.L\.?|S\.A\.?|OÜ|OU|AS-AP)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  const words = cleaned.split(' ').filter(Boolean)
  const collapsed = words.filter((word, index) => index === 0 || word.toLowerCase() !== words[index - 1].toLowerCase()).join(' ')
  return collapsed.length > 23 ? `${collapsed.slice(0, 22)}…` : collapsed
}

function nodeKey(asn: number, _name?: string) {
  return `asn:${asn}`
}

function ixKey(ix: BgpIx) {
  return `ix:${ix.ix_id || ix.name.toLowerCase()}`
}

function pathWeight(path: BgpPath) {
  return Math.max(1.25, Math.min(3.2, 1.25 + (Number(path.share) || 0) * 0.02))
}

function hostLabel(host: BgpHost) {
  return host.name
}

function collectAsns(paths: BgpPath[], index: number, limit: number, coreFirst = false) {
  const totals = new Map<number, { name: string; weight: number }>()
  for (const path of paths) {
    const hop = path.hops?.[index]
    if (!hop) continue
    const row = totals.get(hop.asn) || { name: hop.name, weight: 0 }
    row.weight += Number(path.count) || Number(path.share) || 0
    if (!row.name || row.name.startsWith('AS')) row.name = hop.name
    totals.set(hop.asn, row)
  }
  return [...totals.entries()]
    .sort((a, b) => {
      const aCore = CORE_ASNS[a[0]] || CORE_NAMES.some(value => a[1].name.toLowerCase().includes(value))
      const bCore = CORE_ASNS[b[0]] || CORE_NAMES.some(value => b[1].name.toLowerCase().includes(value))
      return coreFirst ? Number(bCore) - Number(aCore) || b[1].weight - a[1].weight : b[1].weight - a[1].weight
    })
    .slice(0, limit)
}

function barycentricOrder(nodes: MindNode[], links: MindLink[], previous: MindNode[]) {
  const previousY = new Map(previous.map(node => [node.id, node.y]))
  return [...nodes].sort((a, b) => {
    const average = (id: string) => {
      const ys = links
        .filter(link => link.target === id && previousY.has(link.source))
        .map(link => previousY.get(link.source) as number)
      return ys.length ? ys.reduce((sum, value) => sum + value, 0) / ys.length : Number.MAX_SAFE_INTEGER
    }
    return average(a.id) - average(b.id) || (b.weight || 0) - (a.weight || 0) || a.label.localeCompare(b.label)
  })
}

function filterDagLinks(columns: MindNode[][], links: MindLink[]) {
  const nodes = new Map(columns.flat().map(node => [node.id, node]))
  return links.filter(link => {
    const source = nodes.get(link.source)
    const target = nodes.get(link.target)
    return Boolean(source && target && source.column >= 0 && source.column <= 2 && target.column === source.column + 1 && target.column <= 3)
  })
}

function placeColumns(columns: MindNode[][], links: MindLink[]) {
  const maxRows = Math.max(1, ...columns.map(column => column.length))
  const height = Math.max(410, 92 + maxRows * (NODE_HEIGHT + ROW_GAP))
  columns.forEach((column, columnIndex) => {
    const previous = columns[columnIndex - 1] || []
    const ordered = columnIndex > 0 ? barycentricOrder(column, links, previous) : column
    const total = ordered.length * NODE_HEIGHT + Math.max(0, ordered.length - 1) * ROW_GAP
    const start = Math.max(62, (height - total) / 2)
    ordered.forEach((node, index) => {
      node.x = 40 + columnIndex * (NODE_WIDTH + COL_GAP)
      node.y = start + index * (NODE_HEIGHT + ROW_GAP)
      node.column = columnIndex
    })
    columns[columnIndex] = ordered
  })
  return { width: 40 + columns.length * NODE_WIDTH + Math.max(0, columns.length - 1) * COL_GAP + 40, height }
}

function buildSingleLayout(host: BgpHost, depth: 2 | 3, density: 'compact' | 'full', ixExpanded: boolean, showIx: boolean): Layout {
  const paths = (host.paths || []).filter(path => path.hops?.length)
  const visiblePaths = density === 'compact' ? paths.slice(0, 8) : paths
  const root: MindNode = {
    id: 'root', label: hostLabel(host), role: '探针', column: 0, x: 0, y: 0, width: NODE_WIDTH, height: NODE_HEIGHT,
    tone: 'root', detail: `${host.region} · ${host.masked_ip || '地址未公开'}`, regionCode: host.region_code,
  }
  const columns: MindNode[][] = [[root], [], [], []]
  const links: MindLink[] = []
  const origins = new Map<number, MindNode>()
  for (const origin of host.origin_asns || []) {
    const node: MindNode = {
      id: nodeKey(origin.asn, origin.name), label: origin.name, asn: origin.asn, role: '起源 ASN', column: 1, x: 0, y: 0,
      width: NODE_WIDTH, height: NODE_HEIGHT, tone: toneFor(origin.asn, origin.name), detail: '起源网络', weight: 1,
    }
    origins.set(origin.asn, node); columns[1].push(node)
    links.push({ id: `root-${node.id}`, source: root.id, target: node.id, weight: 2.4 })
  }
  const directRows = host.topology_direct?.length
    ? host.topology_direct.map(row => ({ asn: row.asn, name: row.name, weight: row.share ?? row.power ?? 1 }))
    : collectAsns(visiblePaths, 1, density === 'compact' ? 8 : 18).map(([asn, row]) => ({ asn, name: row.name, weight: row.weight }))
  const asnColumns = new Map<number, MindNode>()
  for (const row of directRows.slice(0, density === 'compact' ? 8 : 18)) {
    const asn = row.asn
    if (origins.has(asn)) continue
    const node: MindNode = {
      id: nodeKey(asn, row.name), label: row.name, asn, role: '直连上游', column: 2, x: 0, y: 0,
      width: NODE_WIDTH, height: NODE_HEIGHT, tone: toneFor(asn, row.name), detail: `${row.weight} 次观测`, weight: row.weight,
    }
    asnColumns.set(asn, node); columns[2].push(node)
  }
  const directOriginMap = new Map<number, Set<number>>()
  for (const path of visiblePaths) {
    const origin = path.hops?.[0]
    const direct = path.hops?.[1]
    if (!origin || !direct || !asnColumns.has(direct.asn)) continue
    const set = directOriginMap.get(direct.asn) || new Set<number>()
    set.add(origin.asn); directOriginMap.set(direct.asn, set)
  }
  for (const [asn, target] of asnColumns) {
    const sourceAsns = directOriginMap.get(asn) || new Set(origins.keys())
    for (const originAsn of sourceAsns) {
      const source = origins.get(originAsn)
      if (source && !links.some(link => link.source === source.id && link.target === target.id)) {
        links.push({ id: `${source.id}-${target.id}`, source: source.id, target: target.id, weight: 2 })
      }
    }
  }

  const backboneRows = host.topology_backbone?.length
    ? host.topology_backbone.map(row => ({ asn: row.asn, name: row.name, via_asn: row.via_asn, weight: row.power ?? 1 }))
    : collectAsns(visiblePaths, 2, density === 'compact' ? 8 : 18, true).map(([asn, row]) => ({ asn, name: row.name, via_asn: undefined, weight: row.weight }))
  const backboneMap = new Map<number, MindNode>()
  const backboneColumn: MindNode[] = []
  for (const row of backboneRows.slice(0, depth === 2 ? (density === 'compact' ? 8 : 14) : (density === 'compact' ? 12 : 20))) {
    if (origins.has(row.asn) || asnColumns.has(row.asn) || backboneMap.has(row.asn)) continue
    const node: MindNode = {
      id: nodeKey(row.asn, row.name), label: row.name, asn: row.asn, role: '骨干 / Tier-1', column: 3, x: 0, y: 0,
      width: NODE_WIDTH, height: NODE_HEIGHT, tone: toneFor(row.asn, row.name), detail: `${row.weight} 次邻居观测`, weight: row.weight,
    }
    backboneMap.set(row.asn, node); backboneColumn.push(node)
  }
  columns[3] = backboneColumn
  for (const row of backboneRows) {
    const target = backboneMap.get(row.asn)
    if (!target) continue
    const source = row.via_asn
      ? (asnColumns.get(row.via_asn) || origins.get(row.via_asn))
      : ([...asnColumns.values()][0] || origins.values().next().value)
    if (source && !links.some(link => link.source === source.id && link.target === target.id)) {
      links.push({ id: `${source.id}-${target.id}`, source: source.id, target: target.id, weight: 2.2 })
    }
  }

  const ixRows: Array<{ ix: BgpIx; direct: boolean }> = showIx ? [
    ...(host.ix_direct || []).map(ix => ({ ix, direct: true })),
    ...(host.ix_upstream || []).map(ix => ({ ix, direct: false })),
  ] : []
  const visibleIx = ixExpanded ? ixRows : ixRows.slice(0, MAX_IX)
  const ixColumn: MindNode[] = []
  for (const { ix, direct } of visibleIx) {
    const node: MindNode = {
      id: `${ixKey(ix)}:${direct ? 'direct' : 'upstream'}`, label: ix.name, role: direct ? '本 AS 接入 IX' : '经上游接入 IX', column: columns.length, x: 0, y: 0,
      width: NODE_WIDTH, height: NODE_HEIGHT, tone: 'ix', detail: ix.org_name || '交换中心',
      ixNames: [ix.name],
    }
    ixColumn.push(node)
    const sourceAsn = direct ? ix.source_asn : ix.via_asn
    const source = sourceAsn ? [...columns.flat()].find(item => item.asn === sourceAsn) : origins.values().next().value
    if (source) links.push({ id: `${source.id}-${node.id}`, source: source.id, target: node.id, weight: 1.3, dashed: !direct })
  }
  if (!ixExpanded && ixRows.length > MAX_IX) {
    const more: MindNode = {
      id: 'ix-more', label: `+${ixRows.length - MAX_IX} IX`, role: '展开交换中心', column: columns.length, x: 0, y: 0,
      width: NODE_WIDTH, height: NODE_HEIGHT, tone: 'ix', detail: '点击展开更多 IX', isMoreIx: true,
    }
    ixColumn.push(more)
  }
  if (ixColumn.length) columns.push(ixColumn)
  const dagLinks = filterDagLinks(columns, links)
  const dimensions = placeColumns(columns, dagLinks)
  return { nodes: columns.flat(), links: dagLinks, ...dimensions }
}

function buildFleetLayout(hosts: BgpHost[], density: 'compact' | 'full', showIx: boolean): Layout {
  const columns: MindNode[][] = [[], [], [], []]
  const links: MindLink[] = []
  const asnMap = new Map<number, MindNode>()
  const asnNodes = new Map<number, MindNode>()
  const transitMap = new Map<number, MindNode>()
  const coreMap = new Map<number, MindNode>()
  const ixMap = new Map<string, MindNode>()
  for (const host of hosts) {
    const hostNode: MindNode = {
      id: `host:${host.name}`, label: hostLabel(host), role: `${host.region} · ${host.region_code}`, column: 0, x: 0, y: 0,
      width: NODE_WIDTH, height: NODE_HEIGHT, tone: 'root', detail: `${host.region} · ${host.masked_ip || '地址未公开'}`, regionCode: host.region_code, onHost: host.name,
    }
    columns[0].push(hostNode)
    for (const origin of host.origin_asns || []) {
      let node = asnMap.get(origin.asn)
      if (!node) {
        node = { id: nodeKey(origin.asn, origin.name), label: origin.name, asn: origin.asn, role: '起源 ASN', column: 1, x: 0, y: 0, width: NODE_WIDTH, height: NODE_HEIGHT, tone: toneFor(origin.asn, origin.name), detail: '共享起源网络', hostNames: [] }
        asnMap.set(origin.asn, node); asnNodes.set(origin.asn, node); columns[1].push(node)
      }
      node.hostNames?.push(host.name)
      links.push({ id: `${hostNode.id}-${node.id}`, source: hostNode.id, target: node.id, weight: 1.7 })
    }
    const paths = density === 'compact' ? (host.paths || []).slice(0, 8) : host.paths || []
    for (const path of paths) {
      const transit = path.hops?.[1]
      const core = path.hops?.[2]
      if (transit) {
        let node = transitMap.get(transit.asn) || asnNodes.get(transit.asn)
        if (!node) {
          node = { id: nodeKey(transit.asn, transit.name), label: transit.name, asn: transit.asn, role: '直连中转', column: 2, x: 0, y: 0, width: NODE_WIDTH, height: NODE_HEIGHT, tone: toneFor(transit.asn, transit.name), detail: '多节点共享中转', hostNames: [] }
          transitMap.set(transit.asn, node); asnNodes.set(transit.asn, node); columns[2].push(node)
        }
        node.hostNames?.push(host.name)
        const origin = path.hops?.[0]
        const source = origin ? asnNodes.get(origin.asn) : undefined
        if (source && source.id !== node.id && !links.some(link => link.source === source.id && link.target === node.id)) links.push({ id: `${source.id}-${node.id}`, source: source.id, target: node.id, weight: pathWeight(path) })
      }
      if (core) {
        let node = coreMap.get(core.asn) || asnNodes.get(core.asn)
        if (!node) {
          node = { id: nodeKey(core.asn, core.name), label: core.name, asn: core.asn, role: '核心骨干', column: 3, x: 0, y: 0, width: NODE_WIDTH, height: NODE_HEIGHT, tone: toneFor(core.asn, core.name), detail: '共享核心运营商', hostNames: [] }
          coreMap.set(core.asn, node); asnNodes.set(core.asn, node); columns[3].push(node)
        }
        node.hostNames?.push(host.name)
        const transit = path.hops?.[1]
        const source = transit ? asnNodes.get(transit.asn) : undefined
        if (source && source.id !== node.id && !links.some(link => link.source === source.id && link.target === node.id)) links.push({ id: `${source.id}-${node.id}`, source: source.id, target: node.id, weight: pathWeight(path) })
      }
    }
    if (showIx) for (const ix of [...(host.ix_direct || []), ...(host.ix_upstream || [])].slice(0, density === 'compact' ? 4 : 12)) {
      let node = ixMap.get(ix.name)
      if (!node) {
        node = { id: `fleet-${ixKey(ix)}`, label: ix.name, role: '重点 IX', column: 3, x: 0, y: 0, width: NODE_WIDTH, height: NODE_HEIGHT, tone: 'ix', detail: ix.org_name || '交换中心', hostNames: [] }
        ixMap.set(ix.name, node); columns[3].push(node)
      }
      node.hostNames?.push(host.name)
      const source = ix.source_asn ? asnNodes.get(ix.source_asn) : undefined
      if (source && !links.some(link => link.source === source.id && link.target === node?.id)) links.push({ id: `${source.id}-${node.id}`, source: source.id, target: node.id, weight: 1.3, dashed: Boolean(ix.via_asn) })
    }
  }
  const rankShared = (a: MindNode, b: MindNode) => (b.hostNames?.length || 0) - (a.hostNames?.length || 0) || a.label.localeCompare(b.label)
  columns[1] = columns[1].sort(rankShared).slice(0, 10)
  columns[2] = columns[2].sort(rankShared).slice(0, 10)
  columns[3] = columns[3].sort(rankShared).slice(0, 10)
  for (const node of columns.flat()) {
    if (node.hostNames) node.hostNames = [...new Set(node.hostNames)]
  }
  const dagLinks = filterDagLinks(columns, links)
  const dimensions = placeColumns(columns, dagLinks)
  return { nodes: columns.flat(), links: dagLinks, ...dimensions }
}

export function BgpMindmap({
  hosts,
  query,
  selectedHost,
  onSelectedHost,
}: {
  hosts: BgpHost[]
  query: string
  selectedHost: string | null
  onSelectedHost: (name: string) => void
}) {
  const [mode, setMode] = useState<MindMode>('single')
  const [depth, setDepth] = useState<2 | 3>(2)
  const [density, setDensity] = useState<'compact' | 'full'>('compact')
  const [ixExpanded, setIxExpanded] = useState(false)
  const [showIx, setShowIx] = useState(false)
  const [hoveredNode, setHoveredNode] = useState<string | null>(null)
  const [hoveredLink, setHoveredLink] = useState<string | null>(null)
  const [locked, setLocked] = useState<string | null>(null)
  const selected = hosts.find(host => host.name === selectedHost) || hosts[0]
  const layout = useMemo(() => selected ? (mode === 'single' ? buildSingleLayout(selected, depth, density, ixExpanded, showIx) : buildFleetLayout(hosts, density, showIx)) : { nodes: [], links: [], width: 960, height: 420 }, [density, depth, hosts, ixExpanded, mode, selected, showIx])
  const activeNode = locked || hoveredNode
  const queryText = query.trim().toLowerCase()
  const matches = useMemo(() => queryText
    ? new Set(layout.nodes.filter(node => `${node.asn || ''} ${node.label} ${node.detail}`.toLowerCase().includes(queryText)).map(node => node.id))
    : new Set<string>(), [layout.nodes, queryText])
  const searchFocus = useMemo(() => {
    const nodeIds = new Set(matches)
    const linkIds = new Set<string>()
    for (const link of layout.links) {
      if (matches.has(link.source) || matches.has(link.target)) {
        linkIds.add(link.id)
        nodeIds.add(link.source)
        nodeIds.add(link.target)
      }
    }
    return { nodeIds, linkIds }
  }, [layout.links, matches])
  const focusedLinks = useMemo(() => {
    if (hoveredLink) return new Set([hoveredLink])
    if (!activeNode) return null
    return new Set(layout.links.filter(link => link.source === activeNode || link.target === activeNode).map(link => link.id))
  }, [activeNode, hoveredLink, layout.links])
  const focusedNodes = useMemo(() => {
    if (!focusedLinks) return null
    const nodeIds = new Set<string>(hoveredLink ? [] : (activeNode ? [activeNode] : []))
    for (const link of layout.links) {
      if (focusedLinks.has(link.id)) {
        nodeIds.add(link.source)
        nodeIds.add(link.target)
      }
    }
    return nodeIds
  }, [activeNode, focusedLinks, layout.links])
  const selectedNode = layout.nodes.find(node => node.id === locked) || layout.nodes.find(node => node.id === hoveredNode)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLocked(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    setLocked(null)
    setHoveredNode(null)
    setHoveredLink(null)
    setIxExpanded(false)
  }, [mode, selectedHost])
  const nodeById = new Map(layout.nodes.map(node => [node.id, node]))
  const focus = (id: string) => {
    const node = nodeById.get(id)
    if (node?.isMoreIx) { setIxExpanded(true); return }
    setLocked(current => current === id ? null : id)
    setHoveredNode(null)
    setHoveredLink(null)
    if (node?.onHost) onSelectedHost(node.onHost)
  }
  const roleLabel = selectedNode?.role || ''

  return (
    <div className="card-soft overflow-hidden rounded-xl border border-border/60">
      <div className="flex flex-col gap-3 border-b border-border/50 px-3 py-3 sm:px-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" role="group" aria-label="拓扑主机">
            {hosts.map(host => (
              <button key={host.name} type="button" onClick={() => { onSelectedHost(host.name); setMode('single'); setLocked(null) }} className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${selected?.name === host.name && mode === 'single' ? 'border-primary/60 bg-primary/10 text-foreground' : 'border-border/60 text-muted-foreground hover:bg-muted/70 hover:text-foreground'}`}>
                <Flag code={host.region_code} className="h-3 w-[18px]" />
                <span className="max-w-[9rem] truncate">{host.name}</span>
              </button>
            ))}
          </div>
          <div className="hidden shrink-0 text-[11px] text-muted-foreground sm:block">{mode === 'single' ? '单机思维导图' : '全舰队互联总图'}</div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-muted/60 p-0.5" role="group" aria-label="拓扑模式">
            <button type="button" onClick={() => setMode('single')} className={`rounded-full px-3 py-1 text-xs ${mode === 'single' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>单机导图</button>
            <button type="button" onClick={() => setMode('fleet')} className={`rounded-full px-3 py-1 text-xs ${mode === 'fleet' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>全舰队总图</button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {mode === 'single' && <>
              <button type="button" onClick={() => setDepth(value => value === 2 ? 3 : 2)} className="rounded-full border border-border/60 px-2.5 py-1 hover:bg-muted/70 hover:text-foreground">{depth} 跳</button>
              <button type="button" onClick={() => setDensity(value => value === 'compact' ? 'full' : 'compact')} className="rounded-full border border-border/60 px-2.5 py-1 hover:bg-muted/70 hover:text-foreground">{density === 'compact' ? '精简 Top 8' : '完整'}</button>
            </>}
            <button type="button" onClick={() => setShowIx(value => !value)} className={`rounded-full border border-border/60 px-2.5 py-1 hover:bg-muted/70 hover:text-foreground ${showIx ? 'bg-muted text-foreground' : ''}`}>{showIx ? '隐藏 IX' : '显示 IX'}</button>
          </div>
        </div>
      </div>
      {queryText && matches.size === 0 && <div className="border-b border-border/50 px-4 py-2 text-xs text-muted-foreground">没有匹配「{query}」的 ASN、运营商或 IX。</div>}
      <div className="relative h-[min(68vh,680px)] min-h-[430px] overflow-hidden bg-[radial-gradient(hsl(var(--border)/.42)_1px,transparent_1px)] [background-size:18px_18px]">
        <style>{`.bgp-mindmap-link{stroke:#cbd5e1}.dark .bgp-mindmap-link{stroke:#475569}.bgp-mindmap-link.focus{stroke:hsl(var(--primary))}.bgp-mindmap-endpoint{fill:#cbd5e1}.dark .bgp-mindmap-endpoint{fill:#475569}.bgp-mindmap-endpoint.focus{fill:hsl(var(--primary));stroke:none}svg g[role="button"]{outline:none}svg g[role="button"]:focus-visible{outline:2px solid hsl(var(--primary) / .45);outline-offset:3px}`}</style>
        <svg
          className="h-full w-full select-none"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          preserveAspectRatio="xMidYMid meet"
          width="100%"
          height="100%"
          role="img"
          aria-label={mode === 'single' ? `${selected?.name || ''} BGP 拓扑导图` : '全舰队 BGP 互联总图'}
          onClick={event => { if (event.target === event.currentTarget) setLocked(null) }}
        >
          <g className="edges">
            {layout.links.map(link => {
              const source = nodeById.get(link.source)
              const target = nodeById.get(link.target)
              if (!source || !target) return null
              const x1 = source.x + source.width
              const y1 = source.y + source.height / 2
              const x2 = target.x
              const y2 = target.y + target.height / 2
              const mx = (x1 + x2) / 2
              const focused = focusedLinks ? focusedLinks.has(link.id) : (queryText ? searchFocus.linkIds.has(link.id) : false)
              const dimmed = Boolean(focusedLinks || queryText) && !focused
              return <g key={link.id} opacity={dimmed ? .18 : 1}>
                <path d={`M ${x1} ${y1} C ${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`} fill="none" pointerEvents="stroke" strokeWidth={focused ? 2.2 : 1.5} strokeDasharray={link.dashed ? '4 4' : undefined} className={`bgp-mindmap-link ${focused ? 'focus' : ''} transition-[opacity,stroke-width] duration-150`} onMouseEnter={() => { setHoveredLink(link.id); setHoveredNode(null) }} onMouseLeave={() => setHoveredLink(current => current === link.id ? null : current)} onClick={event => { event.stopPropagation(); setLocked(current => current === target.id ? null : target.id); setHoveredLink(null) }} />
                <circle cx={x2} cy={y2} r={focused ? 2.8 : 2} className={focused ? 'bgp-mindmap-endpoint focus' : 'bgp-mindmap-endpoint'} pointerEvents="none" />
              </g>
            })}
          </g>
          <g className="nodes">
            {layout.nodes.map(node => {
              const style = toneStyle(node.tone)
              const active = focusedNodes ? focusedNodes.has(node.id) : (queryText ? searchFocus.nodeIds.has(node.id) : true)
              const selectedNodeState = locked === node.id
              const primaryLabel = node.asn ? `AS${node.asn}` : node.label.slice(0, 20)
              const secondaryLabel = node.asn ? cleanAsName(node.asn, node.label) : (node.detail || '').slice(0, 24)
              return <g key={node.id} tabIndex={0} role="button" aria-label={`${node.asn ? `AS${node.asn} ` : ''}${node.label}`} opacity={active ? 1 : .18} className="transition-opacity duration-150" onMouseEnter={() => { setHoveredNode(node.id); setHoveredLink(null) }} onMouseLeave={() => setHoveredNode(current => current === node.id ? null : current)} onClick={event => { event.stopPropagation(); focus(node.id) }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); focus(node.id) } }}>
                <title>{node.asn ? `AS${node.asn} · ` : ''}{node.label} · {node.role}{node.detail ? ` · ${node.detail}` : ''}</title>
                {selectedNodeState && <rect x={node.x - 3} y={node.y - 3} width={node.width + 6} height={node.height + 6} rx="13" fill="none" stroke="hsl(var(--primary))" strokeWidth="6" strokeOpacity=".18" />}
                <rect x={node.x} y={node.y} width={node.width} height={node.height} rx="10" fill={style.fill} stroke={selectedNodeState ? 'hsl(var(--primary))' : style.stroke} strokeWidth={selectedNodeState ? 1.8 : 1} />
                {node.regionCode ? <image href={`https://flagcdn.com/${node.regionCode.toLowerCase()}.svg`} x={node.x + 10} y={node.y + 11} width="20" height="14" preserveAspectRatio="none" /> : <circle cx={node.x + 14} cy={node.y + 17} r="4" fill={style.dot} />}
                <text x={node.x + (node.regionCode ? 36 : 25)} y={node.y + 21} fill="hsl(var(--foreground))" fontSize="12" fontWeight="600" fontFamily="Inter, system-ui, sans-serif">{primaryLabel}</text>
                <text x={node.x + 14} y={node.y + 41} fill="hsl(var(--muted-foreground))" fontSize="11" fontFamily="Inter, system-ui, sans-serif">{secondaryLabel}</text>
              </g>
            })}
          </g>
        </svg>
      </div>
      <div className="flex min-h-10 items-center gap-3 border-t border-border/50 px-4 py-2 text-xs text-muted-foreground">
        {selectedNode && locked ? (
          <>
            <div className="min-w-0 flex-1 truncate" title={selectedNode.label}>
              <span className="font-mono font-semibold tabular-nums text-foreground">{selectedNode.asn ? `AS${selectedNode.asn}` : selectedNode.label}</span>
              {selectedNode.asn && <span className="ml-2 text-foreground">{cleanAsName(selectedNode.asn, selectedNode.label)}</span>}
              <span className="ml-2">· {roleLabel}{selectedNode.detail ? ` · ${selectedNode.detail}` : ''}</span>
              {selectedNode.hostNames?.length ? <span className="ml-2">· {selectedNode.hostNames.slice(0, 4).join('、')}{selectedNode.hostNames.length > 4 ? ` 等 ${selectedNode.hostNames.length} 台` : ''}</span> : null}
              {selectedNode.ixNames?.length ? <span className="ml-2">· IX {selectedNode.ixNames.join('、')}</span> : null}
            </div>
            <button type="button" onClick={() => setLocked(null)} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="关闭详情"><X className="h-3.5 w-3.5" /></button>
          </>
        ) : (
          <><Rows3 className="h-3.5 w-3.5 shrink-0" />悬停路径 · 点击节点查看详情</>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/50 px-4 py-2 text-[11px] text-muted-foreground"><span><i className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 align-middle" />RETN</span><span><i className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-sky-500 align-middle" />主流国际运营商</span><span><i className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-middle" />中国三网</span><span className="ml-auto">线宽按观测占比</span></div>
    </div>
  )
}




