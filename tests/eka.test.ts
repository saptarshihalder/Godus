import { test } from 'node:test'
import assert from 'node:assert/strict'
import { direct, endpoint, ekaRequest } from '../worker/eka'
import { fromPlan } from '../src/atlas/import'
import { featured } from '../src/model'

const env = { EKA_BASE_URL: 'https://inference.example/v1/', EKA_API_KEY: 'server-only' }
const design = { ...featured[0].design, cues: ['ice tunnel', 'snowfield'] }
const prompt = 'একটি আশ্রয়'
function reply(value: unknown) {
  return Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] })
}
test('EKA world and edit requests use a fixed operator endpoint and a schema', async () => {
  for (const kind of ['world', 'event'] as const) {
    const answer = kind === 'world' ? design : { asset: 'railway tunnel', weather: 'rain' }
    const result = await direct(env, kind, { prompt }, async (url, init) => {
      assert.equal(String(url), 'https://inference.example/v1/chat/completions')
      assert.equal(init?.redirect, 'error')
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer server-only')
      const body = JSON.parse(String(init?.body))
      assert.equal(body.model, 'eka')
      assert.equal(body.response_format.json_schema.name, kind)
      assert.equal(body.chat_template_kwargs.enable_thinking, false)
      assert.equal(JSON.parse(body.messages[1].content).prompt, prompt)
      assert.match(body.messages[0].content, /railway tunnel/)
      assert.ok(!JSON.stringify(body).includes('server-only'))
      return reply(answer)
    })
    assert.deepEqual(result, answer)
  }
})
test('missing or unsafe EKA configuration fails closed and responses are validated', async () => {
  for (const EKA_BASE_URL of [
    undefined,
    'invalid',
    'http://host/v1',
    'https://user:pass@host/v1',
    'https://host/v1?x=x',
  ]) {
    assert.equal(endpoint({ EKA_BASE_URL }), undefined)
  }
  assert.throws(() => ekaRequest('world', { prompt, base_url: 'https://example.com' }))
  await assert.rejects(direct({}, 'world', { prompt }))
  for (const result of [
    {},
    { asset: 'fantasy-widget' },
    { broken: 'true' },
    { spawn: 'ring', script: 'foo' },
  ]) {
    await assert.rejects(direct(env, 'event', { prompt }, async () => reply(result)))
  }
  await assert.rejects(direct(env, 'world', { prompt }, async () => reply({ ...design, relief: 9 })))
  await assert.rejects(direct(env, 'world', { prompt }, async () => new Response('', { status: 503 })))
})

test('notebook links only import constrained local plans', () => {
  const link = (value: unknown) => '#plan=' + encodeURIComponent(JSON.stringify(value))
  const w = fromPlan(link({ prompt, design }))
  assert.equal(w?.ai, false)
  assert.deepEqual(w?.atlas?.subjects, ['ice tunnel'])
  assert.equal(w?.atlas?.terrain.id, 'snowfield')
  assert.equal(fromPlan(link({ prompt, design, ai: true })), undefined)
  assert.equal(fromPlan(link({ prompt, design: { ...design, events: [] } })), undefined)
  assert.equal(fromPlan(link({ prompt: 'a'.repeat(401), design })), undefined)
  assert.equal(fromPlan('#plan=%ZZ'), undefined)
})
