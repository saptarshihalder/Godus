import { z } from 'zod'
import { plannedLayout, operation, layout } from '../src/model'
import { structures, settings } from '../src/atlas/catalog'

export interface EkaConfig {
  EKA_BASE_URL?: string
  EKA_API_KEY?: string
}

export function endpoint(env: EkaConfig) {
  if (!env.EKA_BASE_URL) return
  try {
    const url = new URL(env.EKA_BASE_URL)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return
    url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions'
    return url
  } catch {
    return
  }
}

const worldGuide =
  'Translate the requested place into a navigable landscape. Honor explicit weather, time and architecture. Give it a short name, a contrasting hex accent and a compatible fallback landmark. In cues list the requested objects first, then terrain and region. Use the closest physical descriptions in English, even for local terms. Avoid adding unrelated objects. Available landscapes: ' +
  [...settings.keys()].join(', ')

const common =
  'Understand any input language. Return only a JSON object satisfying the schema. No code, explicit nudity or sexualized minors. '
const editGuide =
  'Apply only requested changes. Use broken true to shatter and false to rebuild. To add a structure prefer asset over spawn.'
const inputSchema = z
  .object({ prompt: z.string().trim().min(1).max(400), design: layout.optional() })
  .strict()

// Both the notebook and the public Director use the same schema and vocabulary.
export function ekaRequest(kind: 'world' | 'event', input: unknown) {
  const world = kind === 'world'
  const schema = z.toJSONSchema(world ? plannedLayout : operation, { target: 'draft-7' })
  const instruction = world
    ? worldGuide + '. Available structures: ' + [...structures.keys()].join(', ')
    : editGuide
  return {
    model: 'eka',
    messages: [
      { role: 'system', content: common + instruction + '\nJSON schema: ' + JSON.stringify(schema) },
      { role: 'user', content: JSON.stringify(inputSchema.parse(input)) },
    ],
    temperature: 0.2,
    max_tokens: 512,
    chat_template_kwargs: { enable_thinking: false },
    response_format: { type: 'json_schema', json_schema: { name: kind, schema } },
  }
}

export async function direct(
  env: EkaConfig,
  kind: 'world' | 'event',
  input: unknown,
  send: typeof fetch = fetch,
) {
  const url = endpoint(env)
  if (!url) throw Error('EKA-1 is not configured')
  const headers = new Headers({ 'content-type': 'application/json' })
  if (env.EKA_API_KEY) headers.set('Authorization', 'Bearer ' + env.EKA_API_KEY)
  const response = await send(url, {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
    body: JSON.stringify(ekaRequest(kind, input)),
  })
  if (!response.ok) throw Error('EKA-1 unavailable')
  const envelope = z
    .object({
      choices: z.array(z.object({ message: z.object({ content: z.string().max(8192) }) })).min(1),
    })
    .parse(await response.json())
  return validateAnswer(kind, envelope.choices[0].message.content)
}

export function validateAnswer(kind: 'world' | 'event', content: unknown) {
  const result = JSON.parse(z.string().max(8192).parse(content))
  return (kind === 'world' ? plannedLayout.strict() : operation).parse(result)
}
