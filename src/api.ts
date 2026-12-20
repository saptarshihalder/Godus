import { layout, operation, type World } from './model'
let site = '',
  ticket = ''
let mode = 'local'
export async function detect() {
  try {
    const res = await (await fetch('/api/config', { signal: AbortSignal.timeout(3000) })).json()
    site = res.site ?? ''
    mode = res.live ? 'online' : 'local'
  } catch {}
  return mode === 'online'
}
type Challenge = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  remove: (id: string) => void
}
async function verify() {
  if (!site || ticket) return
  const w = window as Window & { turnstile?: Challenge }
  if (!w.turnstile)
    await new Promise<void>((ok, fail) => {
      const script = document.createElement('script')
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.onload = () => ok()
      script.onerror = fail
      document.head.appendChild(script)
    })
  const box = document.createElement('div')
  box.style.cssText = 'position:fixed;z-index:8;left:50%;top:25%;transform:translateX(-50%)'
  document.body.appendChild(box)
  let widget = ''
  try {
    const token = await new Promise<string>((ok, fail) => {
      widget = w.turnstile!.render(box, { sitekey: site, callback: ok, 'error-callback': fail })
      setTimeout(() => fail(new Error('Challenge timed out')), 60000)
    })
    const auth = await request('verify', { token })
    ticket = auth.ticket
  } finally {
    w.turnstile?.remove(widget)
    box.remove()
  }
}
async function request(path: string, body: unknown, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(path === 'generate' ? 60000 : 17000)
  const res = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ticket },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  })
  if (res.status === 403) ticket = ''
  if (!res.ok)
    throw new Error(res.status === 429 ? 'Daily or visitor limit reached' : 'AI service unavailable')
  return res.json()
}
export async function plan(prompt: string, signal: AbortSignal) {
  await verify()
  return layout.parse(await request('world', { prompt }, signal))
}
export async function direct(w: World, prompt: string) {
  await verify()
  return operation.parse(await request('event', { prompt, design: w.design }))
}
export async function draw(
  w: World,
  id: string,
  guide: string,
  reference: string | undefined,
  signal: AbortSignal,
) {
  await verify()
  return (
    await request(
      'generate',
      { prompt: w.prompt, seed: w.seed, design: w.design, id, guide, reference },
      signal,
    )
  ).image as string
}
