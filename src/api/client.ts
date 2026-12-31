const CONNECT_TIMEOUT_MS = 8000
const RECONNECT_DELAY_MS = 2000
const CALL_TIMEOUT_MS = 10000
const MAX_QUEUED_CALLS = 128

const DEBUG = import.meta.env.DEV
const log = (name: string, ...args: unknown[]) => {
  if (DEBUG) console.log(`%c[rpc ${name}]`, 'color:#06b6d4', ...args)
}
const warn = (name: string, ...args: unknown[]) => {
  if (DEBUG) console.warn(`[rpc ${name}]`, ...args)
}

let seq = 0
const nextId = () => `${++seq}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`

interface Pending {
  method: string
  sentAt: number
  resolve: (v: unknown) => void
  reject: (e: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class RpcClient {
  private url: string
  private token: string
  private name: string
  private ws: WebSocket | null = null
  private pending = new Map<string, Pending>()
  private outbox = new Map<string, string>()
  private reconnectTimer?: ReturnType<typeof setTimeout>
  private connectionError?: Error
  private closed = false
  private hasOpened = false
  opened: Promise<void> = Promise.resolve()

  constructor(url: string, token: string, name?: string) {
    this.url = url
    this.token = token
    this.name = name || url

    this.connect()
  }

  private connect() {
    if (this.closed) return
    let ready: (() => void) | undefined
    let fail: ((error: Error) => void) | undefined
    // Before the first successful handshake, each attempt has its own readiness promise.
    if (!this.hasOpened) {
      this.opened = new Promise<void>((resolve, reject) => {
        ready = resolve
        fail = reject
      })
      // A retry may fail before anyone observes its readiness promise.
      void this.opened.catch(() => {})
    }
    const t0 = performance.now()
    log(this.name, 'connecting →', this.url)

    let ws: WebSocket
    try {
      ws = new WebSocket(this.url)
    } catch (error) {
      this.connectionError = error instanceof Error ? error : new Error('WebSocket setup failed')
      fail?.(this.connectionError)
      this.rejectPending(this.connectionError)
      return
    }
    this.ws = ws
    let opened = false

    const timer = setTimeout(() => {
      if (opened) return
      fail?.(new Error(`连接 ${this.url} 超时`))
      ws.close()
    }, CONNECT_TIMEOUT_MS)

    ws.onopen = () => {
      opened = true
      this.hasOpened = true
      clearTimeout(timer)
      log(this.name, `open in ${(performance.now() - t0).toFixed(0)}ms (flush ${this.outbox.size})`)
      ready?.()
      for (const payload of this.outbox.values()) ws.send(payload)
      this.outbox.clear()
    }

    ws.onmessage = e => {
      const data = typeof e.data === 'string' ? e.data : String(e.data)
      let msg: { id?: string | number | null; result?: unknown; error?: { code?: number; message?: string } }
      try { msg = JSON.parse(data) } catch { return }
      if (msg.id == null) return
      const id = String(msg.id)
      const p = this.pending.get(id)
      if (!p) return
      this.pending.delete(id)
      clearTimeout(p.timer)
      const dt = (performance.now() - p.sentAt).toFixed(0)
      if (msg.error) {
        warn(this.name, `← ${p.method} (${dt}ms) error`, msg.error)
        p.reject(new Error(msg.error.message || 'rpc error'))
      } else {
        log(this.name, `← ${p.method} ${dt}ms ${data.length}B (pending=${this.pending.size})`)
        p.resolve(msg.result)
      }
    }

    ws.onclose = ev => {
      clearTimeout(timer)
      this.ws = null
      if (!opened) {
        warn(this.name, `close before open code=${ev.code}`)
        fail?.(new Error(`无法连接 ${this.url}`))
      } else {
        log(this.name, `close code=${ev.code} pending=${this.pending.size}`)
      }
      if (!this.closed) {
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = undefined
          this.connect()
        }, RECONNECT_DELAY_MS)
      }
    }

    ws.onerror = () => warn(this.name, 'ws error')
  }

  async call<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeout = CALL_TIMEOUT_MS,
  ): Promise<T> {
    if (this.closed) throw new Error('connection closed')
    if (this.connectionError) throw this.connectionError
    const ws = this.ws
    const queued = ws?.readyState !== WebSocket.OPEN
    if (queued && this.outbox.size >= MAX_QUEUED_CALLS) throw new Error('RPC queue full')
    const id = nextId()
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      method,
      params: { token: this.token, ...params },
      id,
    })
    log(this.name, `→ ${method} ${queued ? '(queued)' : ''} ${payload.length}B`)

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.outbox.delete(id)
        warn(this.name, `× ${method} timeout ${timeout}ms`)
        reject(new Error(`${method} 超时`))
      }, timeout)
      this.pending.set(id, {
        method,
        sentAt: performance.now(),
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      })
      if (queued) this.outbox.set(id, payload)
      else ws.send(payload)
    })
  }

  private rejectPending(error: Error) {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(error)
    }
    this.pending.clear()
    this.outbox.clear()
  }

  close() {
    this.closed = true
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = undefined
    this.rejectPending(new Error('connection closed'))
    this.ws?.close()
    this.ws = null
  }
}
