import { DurableObject } from 'cloudflare:workers'
import { ekaRequest, validateAnswer } from './eka'

const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const offline = () => reply({ error: 'EKA-1 disconnected' }, 503)
const bad = () => reply({ error: 'Invalid plan' }, 422)
type Kind = 'world' | 'event'

// The launcher retains a random host capability. The paired browser gets
// only its digest, which grants inference but cannot register a host.
async function clientKey(host: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(host))
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function paired(request: Request, sessions: DurableObjectNamespace<EkaSession>) {
  const url = new URL(request.url)
  const key = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
  if (!key) return offline()
  const host = url.pathname === '/api/eka/host'
  if (host) {
    if (
      request.method !== 'GET' ||
      request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
      request.headers.has('Origin')
    )
      return reply({}, 403)
  } else {
    if (
      request.method !== 'POST' ||
      request.headers.get('Origin') !== url.origin ||
      !/^\/api\/eka\/(ready|world|event)$/.test(url.pathname)
    )
      return reply({}, 403)
    if (Number(request.headers.get('content-length') ?? Infinity) > 5000) return reply({}, 413)
  }
  return sessions.getByName(host ? await clientKey(key) : key).fetch(request)
}

export class EkaSession extends DurableObject {
  private pending?: { id: string; kind: Kind; resolve: (response: Response) => void }
  async fetch(request: Request) {
    const name = new URL(request.url).pathname.split('/').at(-1)
    const socket = this.ctx.getWebSockets()[0]
    if (name === 'host') {
      if (socket) return reply({}, 409)
      const [client, server] = Object.values(new WebSocketPair())
      this.ctx.acceptWebSocket(server)
      return new Response(null, { status: 101, webSocket: client })
    }
    if (!socket || socket.readyState !== WebSocket.OPEN) return offline()
    if (name === 'ready') return reply({ connected: true })
    if (name !== 'world' && name !== 'event') return bad()
    try {
      const input = await request.json()
      const payload = ekaRequest(name, input)
      if (this.pending) return reply({ error: 'EKA-1 busy' }, 429)
      const id = crypto.randomUUID()
      const answer = new Promise<Response>((resolve) => {
        this.pending = { id, kind: name, resolve }
      })
      const timer = setTimeout(() => this.pending?.resolve(offline()), 125000)
      try {
        socket.send(JSON.stringify({ id, payload }))
        return await answer
      } finally {
        clearTimeout(timer)
        this.pending = undefined
      }
    } catch {
      return bad()
    }
  }
  webSocketMessage(_ws: WebSocket, data: string | ArrayBuffer) {
    const waiting = this.pending
    if (!waiting) return
    try {
      if (typeof data !== 'string' || data.length > 16000) throw Error()
      const result = JSON.parse(data)
      if (result.id !== waiting.id) return
      waiting.resolve(result.error ? offline() : reply(validateAnswer(waiting.kind, result.content)))
    } catch {
      waiting.resolve(bad())
    }
  }
  webSocketClose(ws: WebSocket) {
    this.pending?.resolve(offline())
    ws.close(1000)
  }
  webSocketError(ws: WebSocket) {
    this.pending?.resolve(offline())
    ws.close(1011)
  }
}
