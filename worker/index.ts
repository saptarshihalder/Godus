import { DurableObject } from 'cloudflare:workers'
import { z } from 'zod'
import { layout, plannedLayout, operation, hash } from '../src/model'
import { charge } from './quota'

interface Env {
  AI?: Ai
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
const text = z.string().trim().min(1).max(400)
const b64 = z
  .string()
  .min(12)
  .max(950000)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/)
const imageRequest = z.object({
  style: z.literal('illustrated').optional(),
  prompt: text,
  design: layout,
  seed: z.number().int().nonnegative(),
  id: z.string().regex(/^-?\d+_-?\d+_[0-7]$/),
  guide: b64,
  reference: b64.optional(),
})
const policy =
  'Use English for the visual description and honor commands in any language. Never output code. Return only the requested tool call. Do not depict explicit nudity or sexualized minors.'
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const fail = (status: number) =>
  json({ error: status === 429 ? 'quota' : 'request unavailable' }, status)

async function run(ai: Ai, kind: string, input: unknown) {
  if (kind === 'generate') {
    const { prompt, seed, guide, reference, design, id, style } = imageRequest.parse(input)
    const form = new FormData()
    form.set('width', '512')
    form.set('height', '512')
    form.set('seed', String(hash(seed + id) % 2147483647))
    form.set(
      'prompt',
      (
        (style === 'illustrated'
          ? 'Paint surface detail into image 0 in an original graphic anime landscape style. Use bold local color, fine colored ink, cel shadow bands, weathered stone, timber and brushwork. Keep the foreground crisp, the rooflines distinct and all haze in the distance. Avoid baked highlights, overlaid fog and cast shadows. Use ' +
            design.accent +
            ' for small highlights. '
          : 'Transform image 0 into a highly detailed realistic environment. ') +
        'Preserve its camera, horizon, perspective, silhouettes, walkable paths and placement exactly. No people, text or overlays. ' +
        (reference ? 'Match the same architecture and materials as image 1. ' : '') +
        'Natural surface detail and neutral diffuse lighting. ' +
        design.biome +
        ' with ' +
        design.landmark +
        '. ' +
        prompt
      ).slice(0, 1200),
    )
    for (const [i, data] of [guide, reference].entries())
      if (data) {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        form.append(
          'input_image_' + i,
          new Blob([bytes], { type: bytes[0] === 137 ? 'image/png' : 'image/jpeg' }),
          'view' + i + (bytes[0] === 137 ? '.png' : '.jpg'),
        )
      }
    const envelope = new Response(form)
    const result = (await ai.run('@cf/black-forest-labs/flux-2-klein-4b', {
      multipart: { body: envelope.body!, contentType: envelope.headers.get('Content-Type')! },
    })) as { image: string }
    if (!result.image) throw new Error('image unavailable')
    return json({ image: result.image })
  }
  const { prompt, design } = z.object({ prompt: text, design: layout.optional() }).parse(input)
  const plan = kind === 'world',
    schema = plan ? plannedLayout : operation
  const instruction = plan
    ? 'Design a navigable world with one central landmark. Honor explicit weather, lighting, terrain and architectural requests. Choose a short atmospheric name, a terrain biome and complementary secondary motifs. Set relief and foliage to suit the environment. Use a contrasting hex accent for enamel, cloth and lamps. Return cues as a list of up to six short English nouns or phrases in order: the requested structure, its companions, the geographic landscape and the regional setting. Translate unfamiliar local terms. Use the closest physical description you can infer. The landmark enum is only a fallback and must not constrain cues.'
    : 'Translate the command into one or more supported changes. Use broken true to shatter the landmark, false to rebuild. Only include changed fields.'
  const name = plan ? 'design_world' : 'edit_world'
  const res = (await ai.run('@cf/google/gemma-4-26b-a4b-it', {
    messages: [
      { role: 'system', content: policy + ' ' + instruction },
      { role: 'user', content: JSON.stringify({ prompt, design }) },
    ],
    tools: [
      {
        type: 'function',
        function: {
          name,
          description: instruction,
          parameters: z.toJSONSchema(schema, { target: 'draft-7' }),
        },
      },
    ],
    chat_template_kwargs: { enable_thinking: false },
    tool_choice: 'required',
    max_completion_tokens: 512,
    temperature: 0.36,
  })) as unknown as {
    choices?: { message: { tool_calls?: { function: { arguments: unknown } }[]; content: string } }[]
    response?: unknown
    tool_calls?: { arguments: unknown }[]
  }
  const msg = res.choices?.[0].message
  const args =
    msg?.tool_calls?.[0]?.function.arguments ??
    res.tool_calls?.[0].arguments ??
    msg?.content ??
    res.response
  return json(schema.parse(typeof args === 'string' ? JSON.parse(args) : args))
}
export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url),
      kind = url.pathname.split('/').at(-1)!
    const live = !!(env.AI && env.TURNSTILE_SECRET && env.TURNSTILE_SITE)
    if (url.pathname === '/api/config') return json({ live, site: live ? env.TURNSTILE_SITE : '' })
    if (request.method !== 'POST' || !/^\/api\/(verify|world|generate|event)$/.test(url.pathname))
      return fail(404)
    if (!live) return fail(503)
    if (request.headers.get('origin') !== url.origin) return fail(403)
    if (
      Number(request.headers.get('content-length') ?? Infinity) > (kind === 'generate' ? 2100000 : 5000)
    )
      return fail(413)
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
      return await run(env.AI!, kind, await request.json())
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
