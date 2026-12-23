import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hfPlan, spaceHost } from '../src/huggingface'
import { operation } from '../src/model'
const host = 'sample-godus.hf.space'
test('only public Hugging Face Space hostnames can be paired', () => {
  assert.equal(spaceHost(host), 'https://' + host)
  for (const bad of [
    'http://localhost',
    'test.hf.space@evil.org',
    'test.hf.space/path',
    'test.hf.space:9000',
    'test.hf.space.evil.org',
    'test.hf.space?token=1',
  ])
    assert.throws(() => spaceHost(bad))
})
test('Gradio plan accepts split UTF-8 and heartbeat messages without sending credentials', async () => {
  const events =
    'event: heartbeat\ndata: null\n\nevent: complete\r\ndata: ' +
    JSON.stringify([JSON.stringify({ name: 'নদী' })]) +
    '\r\n\r\n'
  const chunks = new TextEncoder().encode(events)
  let calls = 0
  const result = await hfPlan(
    host,
    'world',
    { prompt: 'a river' },
    new AbortController().signal,
    async (url, init) => {
      assert.equal(init?.credentials, 'omit')
      assert.equal(init?.redirect, 'error')
      assert.equal(new Headers(init?.headers).has('Authorization'), false)
      if (!calls++) {
        assert.equal(String(url), 'https://' + host + '/gradio_api/call/plan')
        assert.deepEqual(JSON.parse(JSON.parse(String(init?.body)).data[0]), {
          kind: 'world',
          prompt: 'a river',
        })
        return Response.json({ event_id: 'queue-1' })
      }
      assert.equal(String(url), 'https://' + host + '/gradio_api/call/plan/queue-1')
      return new Response(
        new ReadableStream({
          start(controller) {
            for (const byte of chunks) controller.enqueue(Uint8Array.of(byte))
            controller.close()
          },
        }),
      )
    },
  )
  assert.equal(calls, 2)
  assert.deepEqual(result, { name: 'নদী' })
})
test('reject malformed queue ids, interrupted streams, inference failures and unsupported commands', async () => {
  for (const [id, frame] of [
    ['../x', ''],
    ['x', 'event: error\ndata: null\n\n'],
    ['x', 'event: heartbeat\ndata: null\n\n'],
    ['x', 'event: complete\ndata: ["{}"]\n\n'],
  ]) {
    const action = async () =>
      operation.parse(
        await hfPlan(host, 'event', { prompt: 'test' }, new AbortController().signal, async (_, init) =>
          init?.method === 'POST' ? Response.json({ event_id: id }) : new Response(frame),
        ),
      )
    await assert.rejects(action)
  }
})

test('the Space uses current world and edit schemas and catalogue', async () => {
  const { readFileSync } = await import('node:fs')
  const { ekaRequest } = await import('../worker/eka')
  const plans = JSON.parse(readFileSync(new URL('../hf_space/plans.json', import.meta.url), 'utf8'))
  for (const kind of ['world', 'event'] as const) {
    const request = ekaRequest(kind, { prompt: 'test' })
    assert.deepEqual(plans[kind], {
      instruction: request.messages[0].content,
      schema: request.response_format.json_schema.schema,
    })
  }
})
