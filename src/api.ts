import { plannedLayout, operation, type World } from './model'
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
let pending: Promise<void> | undefined
let expiry = 0
function abortable<T>(work: Promise<T>, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel))
  })
}
async function verify(signal: AbortSignal) {
  signal.throwIfAborted()
  if (!site) throw Error('Cloud offline')
  if (ticket && Date.now() < expiry) return
  if (!pending)
    pending = challenge(signal).finally(() => {
      pending = undefined
    })
  await abortable(pending, signal)
}
async function challenge(signal: AbortSignal) {
  const w = window as Window & { turnstile?: Challenge }
  if (!w.turnstile) {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    try {
      await abortable(
        new Promise<void>((ok, fail) => {
          script.onload = () => ok()
          script.onerror = () => fail(Error('Verification offline'))
          document.head.appendChild(script)
        }),
        signal,
      )
    } finally {
      script.remove()
    }
  }
  signal.throwIfAborted()
  const box = document.createElement('div')
  box.style.cssText = 'position:fixed;z-index:8;left:50%;top:12%;transform:translateX(-50%)'
  document.body.appendChild(box)
  let widget = ''
  try {
    const token = await abortable(
      new Promise<string>((ok, fail) => {
        widget = w.turnstile!.render(box, {
          sitekey: site,
          callback: ok,
          'error-callback': () => fail(Error('Verification unavailable')),
        })
      }),
      signal,
    )
    const auth = await request('verify', { token }, signal)
    signal.throwIfAborted()
    ticket = auth.ticket
    expiry = Date.now() + 29 * 60000
  } finally {
    box.remove()
    if (widget) w.turnstile?.remove(widget)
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
  await verify(signal)
  return plannedLayout.parse(await request('world', { prompt }, signal))
}
export async function direct(w: World, prompt: string, cancel: AbortSignal) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(12000)])
  await verify(signal)
  return operation.parse(await request('event', { prompt, design: w.design }, signal))
}
export async function draw(
  w: World,
  id: string,
  guide: string,
  reference: string | undefined,
  signal: AbortSignal,
) {
  await verify(AbortSignal.any([signal, AbortSignal.timeout(14000)]))
  return (
    await request(
      'generate',
      {
        prompt: w.prompt,
        style: w.version === 3 ? 'illustrated' : undefined,
        seed: w.seed,
        design: w.design,
        id,
        guide,
        reference,
      },
      signal,
    )
  ).image as string
}
