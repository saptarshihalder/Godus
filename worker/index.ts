import { DurableObject } from 'cloudflare:workers'
import { z } from 'zod'
import { direct, endpoint, type EkaConfig } from './eka'
import { charge } from './quota'
import { paired, type EkaSession } from './pair'
export { EkaSession } from './pair'

interface Env extends EkaConfig {
  EKA_SESSIONS: DurableObjectNamespace<EkaSession>
  BUDGET: DurableObjectNamespace<Budget>
  TURNSTILE_SECRET?: string
  TURNSTILE_SITE?: string
}
export class Budget extends DurableObject<Env> {
  private sql = this.ctx.storage.sql
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS spend (visitor TEXT PRIMARY KEY, day TEXT, spent INTEGER, ticket TEXT, valid INTEGER)',
    )
  }
  issue(visitor: string) {
    const ticket = crypto.randomUUID(),
      now = Date.now()
    this.sql.exec('DELETE FROM spend WHERE day < ?', new Date(now - 86400000).toISOString().slice(0, 10))
    this.sql.exec(
      'INSERT INTO spend VALUES(?,?,0,?,?) ON CONFLICT(visitor) DO UPDATE SET ticket=excluded.ticket,valid=excluded.valid',
      visitor,
      new Date(now).toISOString().slice(0, 10),
      ticket,
      now + 1800000,
    )
    return ticket
  }
  reserve(visitor: string, ticket: string, kind: string) {
    return this.ctx.storage.transactionSync(() => {
      const now = Date.now(),
        day = new Date(now).toISOString().slice(0, 10)
      const row = this.sql
        .exec('SELECT * FROM spend WHERE visitor=? AND ticket=? AND valid>?', visitor, ticket, now)
        .toArray()[0]
      if (!row) return 403
      const all = this.sql
        .exec('SELECT coalesce(sum(spent),0) AS total FROM spend WHERE day=?', day)
        .one()
      const cost = charge(kind, day === row.day ? Number(row.spent) : 0, Number(all.total))
      if (!cost) return 429
      this.sql.exec(
        'UPDATE spend SET spent=CASE WHEN day=? THEN spent+? ELSE ? END, day=? WHERE visitor=?',
        day,
        cost,
        cost,
        day,
        visitor,
      )
      return 200
    })
  }
}
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const fail = (status: number) =>
  json({ error: status === 429 ? 'quota' : 'request unavailable' }, status)

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url),
      kind = url.pathname.split('/').at(-1)!
    if (url.pathname.startsWith('/api/eka/')) return paired(request, env.EKA_SESSIONS)
    const live = !!(endpoint(env) && env.TURNSTILE_SECRET && env.TURNSTILE_SITE)
    if (url.pathname === '/api/config')
      return json({
        live,
        director: live ? 'soketlabs/EKA-1' : 'local',
        site: live ? env.TURNSTILE_SITE : '',
      })
    if (request.method !== 'POST' || !/^\/api\/(verify|world|event)$/.test(url.pathname))
      return fail(404)
    if (!live) return fail(503)
    if (request.headers.get('origin') !== url.origin) return fail(403)
    if (Number(request.headers.get('content-length') ?? Infinity) > 5000) return fail(413)
    try {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'local'
      const key = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(env.TURNSTILE_SECRET + ip),
      )
      const visitor = btoa(String.fromCharCode(...new Uint8Array(key)))
      const budget = env.BUDGET.getByName('godus')
      if (kind === 'verify') {
        const { token } = z.object({ token: z.string().min(5).max(2048) }).parse(await request.json())
        const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          body: new URLSearchParams({ secret: env.TURNSTILE_SECRET!, response: token, remoteip: ip }),
        })
        const check = await res.json<{ success: boolean; hostname: string }>()
        if (!check.success || check.hostname !== url.hostname) return fail(403)
        return json({ ticket: await budget.issue(visitor) })
      }
      const status = await budget.reserve(
        visitor,
        (request.headers.get('authorization') ?? '').slice(7),
        kind,
      )
      if (status !== 200) return fail(status)
      return json(await direct(env, kind === 'world' ? 'world' : 'event', await request.json()))
    } catch (err) {
      console.warn(
        'Godus upstream or validation failure',
        kind,
        err instanceof Error ? err.name : 'unknown',
      )
      return fail(err instanceof z.ZodError ? 422 : 502)
    }
  },
} satisfies ExportedHandler<Env>
