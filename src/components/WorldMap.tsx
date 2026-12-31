import { createRoot, type Root } from 'react-dom/client'
import { useEffect, useMemo, useRef, useState } from 'react'
import Globe, { type GlobeInstance } from 'globe.gl'
import {
  AlertTriangle,
  ChevronRight,
  Link2,
  Pause,
  Play,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { Card } from './ui/card'
import { Flag } from './Flag'
import { StatusDot } from './StatusDot'
import { displayName, distroLogo } from '../utils/derive'
import { useMeshData } from '../hooks/useMeshData'
import type { Node } from '../types'

const GEO_URL = `${import.meta.env.BASE_URL}world.geo.json`
const TEXTURE_BASE = `${import.meta.env.BASE_URL}textures/`
const EARTH_TEXTURE_URL = `${TEXTURE_BASE}earth-blue-marble.jpg`
const EARTH_TOPOLOGY_URL = `${TEXTURE_BASE}earth-topology.png`
const INITIAL_POV = { lat: 20, lng: 108, altitude: 2.15 }

const COUNTRY_NAMES_ZH: Record<string, string> = {
  AE: '阿联酋',
  AR: '阿根廷',
  AT: '奥地利',
  AU: '澳大利亚',
  BE: '比利时',
  BG: '保加利亚',
  BR: '巴西',
  CA: '加拿大',
  CH: '瑞士',
  CL: '智利',
  CN: '中国',
  CO: '哥伦比亚',
  CZ: '捷克',
  DE: '德国',
  DK: '丹麦',
  ES: '西班牙',
  FI: '芬兰',
  FR: '法国',
  GB: '英国',
  GR: '希腊',
  HK: '香港',
  HU: '匈牙利',
  ID: '印度尼西亚',
  IE: '爱尔兰',
  IL: '以色列',
  IN: '印度',
  IT: '意大利',
  JP: '日本',
  KR: '韩国',
  LT: '立陶宛',
  LU: '卢森堡',
  LV: '拉脱维亚',
  MO: '澳门',
  MX: '墨西哥',
  MY: '马来西亚',
  NL: '荷兰',
  NO: '挪威',
  NZ: '新西兰',
  PH: '菲律宾',
  PL: '波兰',
  PT: '葡萄牙',
  RO: '罗马尼亚',
  RS: '塞尔维亚',
  RU: '俄罗斯',
  SE: '瑞典',
  SG: '新加坡',
  SI: '斯洛文尼亚',
  SK: '斯洛伐克',
  TH: '泰国',
  TR: '土耳其',
  TW: '台湾',
  UA: '乌克兰',
  US: '美国',
  VN: '越南',
  ZA: '南非',
}

const MARKER_OFFSETS: Record<string, [number, number]> = {
  DE: [0.35, 0.3],
  ES: [-0.45, -0.15],
  FI: [0.55, 0.2],
  FR: [-0.3, -0.35],
  GB: [-0.8, 0.35],
  HK: [0.55, -0.35],
  JP: [0.45, 0.35],
  SE: [0.8, 0.4],
  SG: [-0.7, -0.55],
}

interface CountryEntry {
  online: number
  offline: number
  nodes: Node[]
}

interface Props {
  nodes: Node[]
  onOpen?: (uuid: string) => void
}

interface GeoFeature {
  type: 'Feature'
  properties?: { name?: string; cname?: string; [key: string]: unknown }
  geometry: any
}

interface GeoData {
  type: string
  features: GeoFeature[]
}

interface CountryPoint {
  a2: string
  lat: number
  lng: number
  entry: CountryEntry
}

interface ArcDatum {
  startLat: number
  startLng: number
  endLat: number
  endLng: number
  a2: string
  color: string[]
  label: string
}

function arcColorForLatency(ms: number | null): string[] {
  if (ms === null) return ['rgba(56,189,248,0.08)', 'rgba(45,212,191,0.78)', 'rgba(96,165,250,0.04)']
  if (ms < 80) return ['rgba(16,185,129,0.16)', 'rgba(52,211,153,0.92)', 'rgba(16,185,129,0.10)']
  if (ms < 170) return ['rgba(56,189,248,0.16)', 'rgba(34,211,238,0.90)', 'rgba(56,189,248,0.10)']
  if (ms < 250) return ['rgba(245,158,11,0.16)', 'rgba(251,191,36,0.90)', 'rgba(245,158,11,0.10)']
  return ['rgba(244,63,94,0.16)', 'rgba(251,113,133,0.90)', 'rgba(244,63,94,0.10)']
}

function ringBbox(ring: number[][]) {
  let minLng = Infinity
  let maxLng = -Infinity
  let minLat = Infinity
  let maxLat = -Infinity
  for (const [lng, lat] of ring) {
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  }
  return { minLng, maxLng, minLat, maxLat, w: maxLng - minLng, h: maxLat - minLat }
}

function featureCenter(geometry: any): [number, number] | null {
  if (!geometry?.coordinates) return null
  const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates]
  let best: ReturnType<typeof ringBbox> | null = null
  let bestArea = -1
  for (const poly of polygons) {
    const outer = poly?.[0]
    if (!outer?.length) continue
    const bb = ringBbox(outer)
    const area = bb.w * bb.h
    if (area > bestArea) {
      bestArea = area
      best = bb
    }
  }
  if (!best) return null
  return [(best.minLat + best.maxLat) / 2, (best.minLng + best.maxLng) / 2]
}

function countryName(a2: string, fallback?: string) {
  return COUNTRY_NAMES_ZH[a2] || fallback || a2
}

function markerPosition(a2: string, center: [number, number]) {
  const [latOffset, lngOffset] = MARKER_OFFSETS[a2] || [0, 0]
  return { lat: center[0] + latOffset, lng: center[1] + lngOffset }
}

function canUseWebGL() {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
  } catch {
    return false
  }
}

function configureCountryIndicatorDepth(globe: GlobeInstance) {
  globe.scene().traverse((object: any) => {
    const isPolygon = object.__globeObjType === 'polygon' || object.parent?.__globeObjType === 'polygon'
    if (!isPolygon) return
    object.renderOrder = 2
    const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : []
    for (const material of materials) {
      // Keep the country cap above the globe surface while allowing the
      // renderer to occlude it when the country is on the far hemisphere.
      material.depthTest = true
      material.depthWrite = false
      material.needsUpdate = true
    }
  })
}

const MARKER_ALTITUDE = 0.02
const MARKER_HIDE_DOT = 0.24
const MARKER_FULL_DOT = 0.38

function markerOpacity(globe: GlobeInstance, element: HTMLElement) {
  const lat = Number(element.dataset.globeLat)
  const lng = Number(element.dataset.globeLng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return 0
  const point = globe.getCoords(lat, lng, MARKER_ALTITUDE)
  const camera = globe.scene().worldToLocal(globe.camera().position.clone())
  const toCamera = {
    x: camera.x - point.x,
    y: camera.y - point.y,
    z: camera.z - point.z,
  }
  // Normalize the dot product to hide markers near the limb, where the
  // finite-sized HTML labels would otherwise extend outside the silhouette.
  const length = Math.hypot(point.x, point.y, point.z) * Math.hypot(toCamera.x, toCamera.y, toCamera.z)
  if (length === 0) return 0
  const dot = (point.x * toCamera.x + point.y * toCamera.y + point.z * toCamera.z) / length
  const t = Math.min(1, Math.max(0, (dot - MARKER_HIDE_DOT) / (MARKER_FULL_DOT - MARKER_HIDE_DOT)))
  return t * t * (3 - 2 * t)
}

export function WorldMap({ nodes, onOpen }: Props) {
  const [geoData, setGeoData] = useState<GeoData | null>(null)
  const { data: meshData } = useMeshData()
  const [error, setError] = useState<Error | null>(null)
  const [pickedA2, setPickedA2] = useState<string | null>(null)
  const [hoveredA2, setHoveredA2] = useState<string | null>(null)
  const [showArcs, setShowArcs] = useState(true)
  const [autoRotate, setAutoRotate] = useState(true)
  const [tooltipPos, setTooltipPos] = useState({ x: 24, y: 24 })
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const globeHostRef = useRef<HTMLDivElement | null>(null)
  const globeRef = useRef<GlobeInstance | null>(null)
  const markerRootsRef = useRef<Set<Root>>(new Set())
  const activeCountriesRef = useRef<CountryPoint[]>([])
  const hoveredA2Ref = useRef<string | null>(null)
  const autoRotateRef = useRef(true)
  const interactionRef = useRef(false)
  const pointerInsideRef = useRef(false)
  const liveRef = useRef({ byCountry: new Map<string, CountryEntry>(), onOpen })

  useEffect(() => {
    let cancelled = false
    fetch(GEO_URL)
      .then(response => {
        if (!response.ok) throw new Error(`world.geo.json ${response.status}`)
        return response.json() as Promise<GeoData>
      })
      .then(data => {
        if (!cancelled) setGeoData(data)
      })
      .catch(reason => {
        if (!cancelled) setError(reason instanceof Error ? reason : new Error(String(reason)))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const { byCountry, total } = useMemo(() => {
    const map = new Map<string, CountryEntry>()
    let total = 0
    for (const node of nodes) {
      const a2 = node.meta?.region?.trim().toUpperCase()
      if (!a2 || !/^[A-Z]{2}$/.test(a2)) continue
      total++
      const entry = map.get(a2) || { online: 0, offline: 0, nodes: [] }
      if (node.online) entry.online++
      else entry.offline++
      entry.nodes.push(node)
      map.set(a2, entry)
    }
    return { byCountry: map, total }
  }, [nodes])

  useEffect(() => {
    liveRef.current = { byCountry, onOpen }
  }, [byCountry, onOpen])

  const centers = useMemo(() => {
    const result = new Map<string, [number, number]>()
    for (const feature of geoData?.features || []) {
      const a2 = feature.properties?.name?.toUpperCase()
      if (!a2) continue
      const center = featureCenter(feature.geometry)
      if (center) result.set(a2, center)
    }
    return result
  }, [geoData])

  const activeCountries = useMemo(() => {
    return [...byCountry.entries()]
      .map(([a2, entry]) => {
        const center = centers.get(a2) || [20, 0]
        const point = markerPosition(a2, center)
        return { a2, entry, lat: point.lat, lng: point.lng }
      })
      .sort((a, b) => countryName(a.a2).localeCompare(countryName(b.a2), 'zh-CN'))
  }, [byCountry, centers])

  useEffect(() => {
    activeCountriesRef.current = activeCountries
  }, [activeCountries])

  useEffect(() => {
    hoveredA2Ref.current = hoveredA2
  }, [hoveredA2])

  const activeCountryCodesSignature = useMemo(
    () => activeCountries.map(country => country.a2).join('|'),
    [activeCountries],
  )
  const markerSignature = useMemo(
    () => activeCountries.map(country => `${country.a2}:${country.lat.toFixed(3)}:${country.lng.toFixed(3)}:${country.entry.nodes.length}`).join('|'),
    [activeCountries],
  )
  const arcSignature = useMemo(
    () => activeCountries.map(country => `${country.a2}:${country.lat.toFixed(3)}:${country.lng.toFixed(3)}`).join('|'),
    [activeCountries],
  )

  const polygons = useMemo(() => {
    if (!geoData) return []
    return geoData.features.flatMap(feature => {
      const a2 = feature.properties?.name?.toUpperCase()
      if (!a2 || !activeCountryCodesSignature.split('|').includes(a2)) return []
      return [{ ...feature, a2 }]
    })
  }, [geoData, activeCountryCodesSignature])

  const arcs = useMemo<ArcDatum[]>(() => {
    if (activeCountries.length < 2) return []
    const byA2 = new Map(activeCountries.map(c => [c.a2, c]))
    if (meshData?.nodes?.length && meshData?.pairs?.length) {
      const nodeByKey = new Map(meshData.nodes.map(n => [n.node_key, n]))
      const bestByCountryPair = new Map<string, { srcName: string; dstName: string; srcA2: string; dstA2: string; ms: number }>()
      for (const pair of meshData.pairs) {
        if (pair.status !== 'ok' || pair.avg_ms === null) continue
        const s = nodeByKey.get(pair.src)
        const d = nodeByKey.get(pair.dst)
        if (!s || !d || s.region === d.region) continue
        if (!byA2.has(s.region) || !byA2.has(d.region)) continue
        const key = [s.region, d.region].sort().join('-')
        const prev = bestByCountryPair.get(key)
        if (!prev || pair.avg_ms < prev.ms) {
          bestByCountryPair.set(key, {
            srcName: s.name,
            dstName: d.name,
            srcA2: s.region,
            dstA2: d.region,
            ms: pair.avg_ms,
          })
        }
      }
      const selected = [...bestByCountryPair.values()]
        .sort((a, b) => {
          const aHk = a.srcA2 === 'HK' || a.dstA2 === 'HK' ? 0 : 1
          const bHk = b.srcA2 === 'HK' || b.dstA2 === 'HK' ? 0 : 1
          return aHk - bHk || a.ms - b.ms
        })
        .slice(0, 14)
      if (selected.length > 0) {
        return selected.map(item => {
          const start = byA2.get(item.srcA2)!
          const end = byA2.get(item.dstA2)!
          const pill = '<div style="padding:4px 8px;border-radius:6px;background:rgba(15,23,42,0.92);border:1px solid rgba(148,163,184,0.28);color:#f8fafc;font-size:11px;font-family:Inter,system-ui,sans-serif;white-space:nowrap;">' + item.srcName + ' → ' + item.dstName + ' · <strong>' + item.ms.toFixed(1) + ' ms</strong></div>'
          return {
            startLat: start.lat,
            startLng: start.lng,
            endLat: end.lat,
            endLng: end.lng,
            a2: item.dstA2,
            color: arcColorForLatency(item.ms),
            label: pill,
          }
        })
      }
    }
    const hub = activeCountries.find(country => country.a2 === 'HK') || activeCountries[0]
    return activeCountries
      .filter(country => country.a2 !== hub.a2)
      .slice(0, 14)
      .map(country => ({
        startLat: hub.lat,
        startLng: hub.lng,
        endLat: country.lat,
        endLng: country.lng,
        a2: country.a2,
        color: arcColorForLatency(null),
        label: countryName(hub.a2) + ' → ' + countryName(country.a2),
      }))
  }, [arcSignature, meshData])

  const positionTooltip = (a2: string | null) => {
    const globe = globeRef.current
    const wrap = wrapRef.current
    if (!a2 || !globe || !wrap) return
    const country = activeCountriesRef.current.find(item => item.a2 === a2)
    if (!country) return
    const screen = globe.getScreenCoords(country.lat, country.lng, 0.08)
    const width = wrap.clientWidth
    const height = wrap.clientHeight
    setTooltipPos({
      x: Math.max(12, Math.min(width - 286, screen.x + 14)),
      y: Math.max(12, Math.min(height - 210, screen.y - 20)),
    })
  }

  const setHoverCountry = (a2: string | null) => {
    setHoveredA2(a2)
    if (a2) positionTooltip(a2)
  }

  const pauseAutoRotate = () => {
    interactionRef.current = true
    if (globeRef.current) globeRef.current.controls().autoRotate = false
  }

  const restoreAutoRotate = () => {
    interactionRef.current = pointerInsideRef.current
    if (globeRef.current) globeRef.current.controls().autoRotate = !pointerInsideRef.current && autoRotateRef.current
  }

  useEffect(() => {
    if (!geoData || !globeHostRef.current || globeRef.current) return
    if (!canUseWebGL()) {
      setError(new Error('当前浏览器不支持 WebGL，无法显示 3D 地球'))
      return
    }

    let globe: GlobeInstance
    try {
      globe = new Globe(globeHostRef.current, {
        rendererConfig: { antialias: true, alpha: true, powerPreference: 'high-performance' },
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason : new Error(String(reason)))
      return
    }

    globeRef.current = globe
    globe
      .width(globeHostRef.current.clientWidth)
      .height(globeHostRef.current.clientHeight)
      .backgroundColor('rgba(0,0,0,0)')
      .globeImageUrl(EARTH_TEXTURE_URL)
      .bumpImageUrl(EARTH_TOPOLOGY_URL)
      .showAtmosphere(true)
      .atmosphereColor('#60a5fa')
      .atmosphereAltitude(0.12)
      .pointOfView(INITIAL_POV)
      .polygonGeoJsonGeometry((d: any) => d.geometry)
      .polygonCapCurvatureResolution(5)
      .polygonSideColor(() => 'rgba(74, 222, 128, 0.24)')
      .polygonStrokeColor((d: any) => (liveRef.current.byCountry.get(d.a2)?.offline ? '#fb7185' : '#4ade80'))
      .polygonAltitude(() => 0.015)
      .polygonsTransitionDuration(420)
      .htmlAltitude(MARKER_ALTITUDE)
      .htmlTransitionDuration(450)
      .htmlElementVisibilityModifier((element, isVisible) => {
        const opacity = isVisible ? markerOpacity(globe, element) : 0
        const visible = opacity > 0
        element.style.display = visible ? '' : 'none'
        element.style.visibility = visible ? 'visible' : 'hidden'
        element.style.opacity = String(opacity)
        element.style.pointerEvents = visible ? 'auto' : 'none'
      })
      .arcColor((d: any) => d.color || ['rgba(56,189,248,0.08)', 'rgba(45,212,191,0.78)', 'rgba(96,165,250,0.04)'])
      .arcStroke(0.55)
      .arcAltitudeAutoScale(0.42)
      .arcDashLength(0.42)
      .arcDashGap(1.6)
      .arcDashInitialGap(() => Math.random() * 2)
      .arcDashAnimateTime(4200)
      .arcCurveResolution(48)
      .showPointerCursor(true)
      .onPolygonHover((polygon: any) => setHoverCountry(polygon?.a2 || null))
      .onPolygonClick((polygon: any) => {
        const entry = liveRef.current.byCountry.get(polygon?.a2)
        if (!entry) return
        pauseAutoRotate()
        if (entry.nodes.length === 1) liveRef.current.onOpen?.(entry.nodes[0].uuid)
        else setPickedA2(polygon.a2)
      })
      .onZoom(() => {
        if (hoveredA2Ref.current) positionTooltip(hoveredA2Ref.current)
      })
      .onGlobeReady(() => {
        const material = globe.globeMaterial() as any
        if (material && 'bumpScale' in material) material.bumpScale = 0.68
      })

    const controls = globe.controls()
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = false
    controls.autoRotate = true
    controls.autoRotateSpeed = 0.22
    controls.minDistance = 112
    controls.maxDistance = 360
    controls.addEventListener('start', pauseAutoRotate)
    controls.addEventListener('end', restoreAutoRotate)
    const handleControlsChange = () => {
      if (hoveredA2Ref.current) positionTooltip(hoveredA2Ref.current)
    }
    controls.addEventListener('change', handleControlsChange)

    const resizeObserver = new ResizeObserver(() => {
      if (!globeHostRef.current || !globeRef.current) return
      globeRef.current.width(globeHostRef.current.clientWidth).height(globeHostRef.current.clientHeight)
      if (hoveredA2Ref.current) positionTooltip(hoveredA2Ref.current)
    })
    resizeObserver.observe(globeHostRef.current)

    return () => {
      resizeObserver.disconnect()
      controls.removeEventListener('start', pauseAutoRotate)
      controls.removeEventListener('end', restoreAutoRotate)
      controls.removeEventListener('change', handleControlsChange)
      controls.dispose()
      markerRootsRef.current.forEach(root => root.unmount())
      markerRootsRef.current.clear()
      try {
        globe.renderer().dispose()
        globe._destructor()
      } catch {
        // The renderer can already be disposed by the Globe destructor.
      }
      globeRef.current = null
      if (globeHostRef.current) globeHostRef.current.replaceChildren()
    }
  }, [geoData])

  useEffect(() => {
    autoRotateRef.current = autoRotate
    if (globeRef.current && !interactionRef.current) globeRef.current.controls().autoRotate = autoRotate
  }, [autoRotate])

  useEffect(() => {
    const globe = globeRef.current
    if (!globe) return
    globe
      .polygonsData(polygons as object[])
      .polygonGeoJsonGeometry((d: any) => d.geometry)
      .polygonAltitude((d: any) => (d.a2 === hoveredA2Ref.current ? 0.032 : 0.015))
      .polygonsTransitionDuration(420)
    configureCountryIndicatorDepth(globe)
  }, [polygons, activeCountryCodesSignature])

  useEffect(() => {
    const globe = globeRef.current
    if (!globe) return

    markerRootsRef.current.forEach(root => root.unmount())
    markerRootsRef.current.clear()

    globe
      .htmlElementsData(activeCountries as object[])
      .htmlLat((d: any) => d.lat)
      .htmlLng((d: any) => d.lng)
      .htmlAltitude(() => MARKER_ALTITUDE)
      .htmlElement((d: any) => {
        const marker = document.createElement('div')
        marker.className = 'pointer-events-auto'
        marker.dataset.globeLat = String(d.lat)
        marker.dataset.globeLng = String(d.lng)
        const root = createRoot(marker)
        markerRootsRef.current.add(root)
        root.render(
          <GlobeMarker
            code={d.a2}
            count={d.entry.nodes.length}
            onEnter={() => {
              pauseAutoRotate()
              setHoverCountry(d.a2)
            }}
            onLeave={() => setHoverCountry(null)}
            onClick={() => {
              pauseAutoRotate()
              const entry = liveRef.current.byCountry.get(d.a2)
              if (!entry) return
              if (entry.nodes.length === 1) liveRef.current.onOpen?.(entry.nodes[0].uuid)
              else setPickedA2(d.a2)
            }}
          />,
        )
        return marker
      })
  }, [markerSignature])

  useEffect(() => {
    const globe = globeRef.current
    if (!globe) return
    globe
      .arcsData(showArcs ? (arcs as object[]) : [])
      .arcStartLat((d: any) => d.startLat)
      .arcStartLng((d: any) => d.startLng)
      .arcEndLat((d: any) => d.endLat)
      .arcEndLng((d: any) => d.endLng)
      .arcColor((d: any) => d.color)
      .arcLabel((d: any) => d.label)
      .arcDashLength(0.42)
      .arcDashGap(1.6)
      .arcDashAnimateTime(4200)
  }, [arcs, showArcs])

  useEffect(() => {
    if (!globeRef.current) return
    globeRef.current
      .polygonAltitude((d: any) => (d.a2 === hoveredA2 ? 0.032 : 0.015))
      .polygonCapColor((d: any) => {
        const entry = liveRef.current.byCountry.get(d.a2)
        if (entry?.offline) return d.a2 === hoveredA2 ? 'rgba(251,113,133,0.62)' : 'rgba(251,113,133,0.38)'
        return d.a2 === hoveredA2 ? 'rgba(34,197,94,0.58)' : 'rgba(34,197,94,0.36)'
      })
      .polygonSideColor((d: any) =>
        liveRef.current.byCountry.get(d.a2)?.offline ? 'rgba(251,113,133,0.28)' : 'rgba(74,222,128,0.22)',
      )
      .polygonStrokeColor((d: any) => (liveRef.current.byCountry.get(d.a2)?.offline ? '#fb7185' : '#4ade80'))
    configureCountryIndicatorDepth(globeRef.current)
  }, [byCountry, hoveredA2])

  const renderEntry = pickedA2 ? byCountry.get(pickedA2) ?? null : null

  const zoomBy = (factor: number) => {
    const globe = globeRef.current
    if (!globe) return
    pauseAutoRotate()
    const current = globe.pointOfView()
    globe.pointOfView({ altitude: Math.min(3.35, Math.max(0.42, current.altitude * factor)) }, 280)
  }

  const resetView = () => {
    if (!globeRef.current) return
    pauseAutoRotate()
    globeRef.current.pointOfView(INITIAL_POV, 720)
  }

  const jumpTo = (country: CountryPoint) => {
    if (!globeRef.current) return
    pauseAutoRotate()
    globeRef.current.pointOfView({ lat: country.lat, lng: country.lng, altitude: 0.72 }, 900)
  }

  return (
    <Card className="p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between px-1">
        <div>
          <div className="text-sm font-semibold text-foreground/90">地理位置</div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">真实卫星地貌 · 3D 交互地球</div>
        </div>
        <div className="text-xs font-mono text-muted-foreground">{total} 个节点</div>
      </div>

      <div
        ref={wrapRef}
        className="relative h-[520px] w-full overflow-hidden rounded-xl border border-border/60 bg-[#020617] shadow-inner sm:h-[620px]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 48%, rgba(30,64,175,0.16), transparent 49%), radial-gradient(circle at 16% 24%, rgba(148,163,184,0.16) 0 0.7px, transparent 0.9px), radial-gradient(circle at 74% 70%, rgba(125,211,252,0.15) 0 0.65px, transparent 0.9px), radial-gradient(circle at 30% 82%, rgba(255,255,255,0.12) 0 0.55px, transparent 0.8px)',
          backgroundSize: 'auto, 154px 126px, 220px 184px, 280px 210px',
        }}
        onMouseEnter={() => {
          pointerInsideRef.current = true
          pauseAutoRotate()
        }}
        onMouseLeave={() => {
          pointerInsideRef.current = false
          setHoverCountry(null)
          restoreAutoRotate()
        }}
      >
        <div ref={globeHostRef} className="absolute inset-0" />

        {!error && !geoData && (
          <div className="absolute inset-0 z-30 flex items-center justify-center text-sm text-white/70">正在加载地球数据…</div>
        )}

        {error && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 px-4 text-center text-sm text-white/80">
            <AlertTriangle className="h-5 w-5 text-amber-400" />
            <div>3D 地图暂不可用</div>
            <div className="max-w-md text-xs text-white/50">{error.message}</div>
          </div>
        )}

        {!error && geoData && total === 0 && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-sm text-white/60">
            没有节点设置过国家代码
          </div>
        )}

        <div className="pointer-events-none absolute right-3 top-3 z-20 flex items-center gap-1 rounded-xl border border-white/10 bg-slate-950/60 p-1.5 text-white shadow-xl shadow-black/20 backdrop-blur-md">
          <ControlButton label="放大" onClick={() => zoomBy(0.78)}>
            <ZoomIn className="h-3.5 w-3.5" />
          </ControlButton>
          <ControlButton label="缩小" onClick={() => zoomBy(1.28)}>
            <ZoomOut className="h-3.5 w-3.5" />
          </ControlButton>
          <ControlButton label="重置视角" onClick={resetView}>
            <RotateCcw className="h-3.5 w-3.5" />
          </ControlButton>
          <ControlButton
            label={autoRotate ? '暂停自转' : '开启自转'}
            onClick={() => {
              const next = !autoRotate
              autoRotateRef.current = next
              setAutoRotate(next)
              if (globeRef.current) globeRef.current.controls().autoRotate = next
            }}
          >
            {autoRotate ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </ControlButton>
          <ControlButton
            active={showArcs}
            label={showArcs ? '隐藏光弧' : '显示光弧'}
            onClick={() => setShowArcs(value => !value)}
          >
            <Link2 className="h-3.5 w-3.5" />
          </ControlButton>
        </div>

        {hoveredA2 && byCountry.get(hoveredA2) && (
          <HoverTooltip
            a2={hoveredA2}
            entry={byCountry.get(hoveredA2)!}
            style={{ left: tooltipPos.x, top: tooltipPos.y }}
          />
        )}

        {renderEntry && pickedA2 && (
          <NodePopover
            a2={pickedA2}
            entry={renderEntry}
            onPick={uuid => {
              setPickedA2(null)
              onOpen?.(uuid)
            }}
            onClose={() => setPickedA2(null)}
          />
        )}

        {activeCountries.length > 0 && (
          <div className="absolute bottom-3 left-3 right-3 z-20 flex gap-1.5 overflow-x-auto rounded-xl border border-white/10 bg-slate-950/60 p-1.5 shadow-xl shadow-black/20 backdrop-blur-md scrollbar-thin">
            {activeCountries.map(country => (
              <button
                key={country.a2}
                type="button"
                onClick={() => jumpTo(country)}
                onMouseEnter={() => setHoverCountry(country.a2)}
                onMouseLeave={() => setHoverCountry(null)}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1.5 text-[11px] text-white/85 transition-colors hover:border-cyan-300/50 hover:bg-cyan-300/10"
              >
                <Flag code={country.a2} className="h-3.5 w-5 rounded-[2px]" />
                <span>{countryName(country.a2)}</span>
                <span className={country.entry.offline ? 'text-rose-300' : 'text-emerald-300'}>
                  {country.entry.nodes.length}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Card>
  )
}

function ControlButton({
  children,
  label,
  onClick,
  active = false,
}: {
  children: React.ReactNode
  label: string
  onClick: () => void
  active?: boolean
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
        active ? 'bg-cyan-400/20 text-cyan-200' : 'text-white/70 hover:bg-white/10 hover:text-white'
      }`}
    >
      {children}
    </button>
  )
}

function GlobeMarker({
  code,
  count,
  onEnter,
  onLeave,
  onClick,
}: {
  code: string
  count: number
  onEnter: () => void
  onLeave: () => void
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={`${countryName(code)} ${count} 台`}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onFocus={onEnter}
      onBlur={onLeave}
      onClick={event => {
        event.stopPropagation()
        onClick()
      }}
      className="group relative flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-slate-950/40 shadow-[0_0_22px_rgba(56,189,248,0.42)] backdrop-blur-sm transition-transform duration-200 hover:scale-125 focus:outline-none focus:ring-2 focus:ring-cyan-300/80"
    >
      <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(45,212,191,0.52),transparent_68%)]" />
      <span className="relative flex h-6 w-8 items-center justify-center overflow-hidden rounded-md border border-white/50 bg-slate-900/80 shadow-lg">
        <Flag code={code} className="h-full w-full rounded-none" />
      </span>
      {count > 1 && (
        <span className="absolute -right-1.5 -top-1.5 min-w-4 rounded-full border border-cyan-200/50 bg-cyan-500 px-1 text-center text-[9px] font-bold leading-4 text-slate-950 shadow-lg">
          {count}
        </span>
      )}
    </button>
  )
}

function HoverTooltip({
  a2,
  entry,
  style,
}: {
  a2: string
  entry: CountryEntry
  style: React.CSSProperties
}) {
  return (
    <div
      className="pointer-events-none absolute z-30 w-64 rounded-xl border border-white/15 bg-slate-950/92 p-3 text-white shadow-2xl shadow-black/35 backdrop-blur-xl"
      style={style}
    >
      <div className="mb-2 flex items-center gap-2 border-b border-white/10 pb-2">
        <Flag code={a2} className="h-4 w-6 rounded-[2px]" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{countryName(a2)}</div>
          <div className="mt-0.5 text-[11px] text-white/60">
            共 {entry.nodes.length} 台 · <span className="text-emerald-300">{entry.online} 在线</span>
            {entry.offline > 0 && <span className="text-rose-300"> / {entry.offline} 离线</span>}
          </div>
        </div>
      </div>
      <div className="space-y-1">
        {entry.nodes.map(node => (
          <div key={node.uuid} className="flex min-w-0 items-center gap-2 text-xs text-white/85">
            <StatusDot online={node.online} className="h-1.5 w-1.5" />
            <span className="truncate">{displayName(node)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function NodePopover({
  a2,
  entry,
  onPick,
  onClose,
}: {
  a2: string
  entry: CountryEntry
  onPick: (uuid: string) => void
  onClose: () => void
}) {
  return (
    <div
      className="absolute right-3 top-16 z-40 w-64 overflow-hidden rounded-xl border border-white/15 bg-slate-950/95 text-white shadow-2xl shadow-black/40 backdrop-blur-xl"
      onClick={event => event.stopPropagation()}
      onMouseDown={event => event.stopPropagation()}
    >
      <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2.5">
        <Flag code={a2} className="h-4 w-6 rounded-[2px]" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{countryName(a2)}</div>
          <div className="mt-0.5 text-[11px] text-white/60">
            <span className="text-emerald-300">{entry.online} 在线</span>
            {entry.offline > 0 && <span className="ml-2 text-rose-300">{entry.offline} 离线</span>}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭"
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-white/60 hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="max-h-72 overflow-auto py-1">
        {entry.nodes.map(node => {
          const logo = distroLogo(node)
          return (
            <button
              key={node.uuid}
              type="button"
              onClick={() => onPick(node.uuid)}
              className="group flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-white/85 transition-colors hover:bg-white/10"
            >
              <StatusDot online={node.online} className="h-1.5 w-1.5" />
              {logo && <img src={logo} alt="" className="h-3.5 w-3.5 shrink-0 object-contain opacity-80" loading="lazy" />}
              <span className="flex-1 truncate">{displayName(node)}</span>
              <ChevronRight className="h-3 w-3 shrink-0 text-white/35 transition-transform group-hover:translate-x-0.5 group-hover:text-white/70" />
            </button>
          )
        })}
      </div>
    </div>
  )
}
