// A Space receives only the prompt and (for edits) the current design.
// Never pass session capabilities, visitor tickets or Cloudflare secrets.
export function spaceHost(value: string) {
  const host = value.toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.hf\.space$/.test(host))
    throw Error('Invalid Hugging Face Space')
  return 'https://' + host
}

export async function checkSpace(host: string) {
  const response = await fetch(spaceHost(host) + '/gradio_api/info', {
    signal: AbortSignal.timeout(18000),
    credentials: 'omit',
    redirect: 'error',
  })
  if (!response.ok || !(await response.json()).named_endpoints?.['/plan']) throw Error('Space not ready')
}

export async function hfPlan(
  host: string,
  kind: 'world' | 'event',
  body: unknown,
  signal: AbortSignal,
  send: typeof fetch = fetch,
) {
  const route = spaceHost(host) + '/gradio_api/call/plan'
  const options = {
    signal,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  } as const
  const job = await send(route, {
    ...options,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: [JSON.stringify({ kind, ...(body as object) })] }),
  })
  if (!job.ok) throw Error('Hugging Face queue unavailable')
  const { event_id } = await job.json()
  if (typeof event_id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(event_id))
    throw Error('Invalid event ID')
  const stream = await send(route + '/' + event_id, options)
  if (!stream.ok || !stream.body) throw Error('Hugging Face job unavailable')
  const reader = stream.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      if (buffer.length > 65536) throw Error('Oversized plan')
      const events = buffer.split(/\r?\n\r?\n/)
      buffer = done ? '' : events.pop()!
      for (const event of events) {
        const type = /^event:\s*(\w+)/m.exec(event)?.[1]
        if (type === 'error') throw Error('Space inference failed')
        if (type !== 'complete') continue
        const data = event
          .split(/\r?\n/)
          .filter((row) => row.startsWith('data:'))
          .map((row) => row.slice(5).trimStart())
          .join('\n')
        const answer = JSON.parse(data)?.[0]
        if (typeof answer !== 'string' || answer.length > 8192) throw Error('Invalid plan')
        return JSON.parse(answer)
      }
      if (done) throw Error('Incomplete plan')
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}
