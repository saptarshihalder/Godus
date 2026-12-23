import { hfPlan, checkSpace } from './huggingface'
import { plannedLayout, operation, type World } from './model'
let site = '',
  ticket = ''
// Pairing is opt-in and scoped to this tab. Never store the capability with a save.
let pairedKey = '',
  hfHost = ''
export const paired = () => !!(pairedKey || hfHost)
export const space = () => hfHost
export async function connectSpace(host: string) {
  await checkSpace(host)
  hfHost = host
}
export function unpair() {
  pairedKey = hfHost = ''
}
async function sessionCall(key: string, path: string, body: unknown, signal: AbortSignal) {
  const res = await fetch('/api/eka/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(body),
    signal,
    redirect: 'error',
  })
  if (!res.ok) throw Error('EKA-1 session unavailable')
  return res.json()
}
export async function pair(key: string) {
  if (!/^[0-9a-f]{64}$/.test(key)) throw Error('Invalid session')
  const info = await sessionCall(key, 'ready', {}, AbortSignal.timeout(6500))
  if (info.connected !== true) throw Error('EKA-1 unavailable')
  pairedKey = key
}
export const planningTimeout = () => (pairedKey ? 130000 : hfHost ? 180000 : 14000)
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
  const timeout = AbortSignal.timeout(17000)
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
  if (hfHost) return plannedLayout.parse(await hfPlan(hfHost, 'world', { prompt }, signal))
  if (pairedKey) return plannedLayout.parse(await sessionCall(pairedKey, 'world', { prompt }, signal))
  await verify(signal)
  return plannedLayout.parse(await request('world', { prompt }, signal))
}
export async function direct(w: World, prompt: string, cancel: AbortSignal) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(paired() ? planningTimeout() : 12000)])
  if (hfHost) return operation.parse(await hfPlan(hfHost, 'event', { prompt, design: w.design }, signal))
  if (pairedKey)
    return operation.parse(await sessionCall(pairedKey, 'event', { prompt, design: w.design }, signal))
  await verify(signal)
  return operation.parse(await request('event', { prompt, design: w.design }, signal))
}
