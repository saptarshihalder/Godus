import { fromPlan } from './atlas/import'
import './style.css'
import { compose, assetForEdit } from './atlas/plan'
import {
  createElement,
  Play,
  ChevronLeft,
  ChevronRight,
  Layers,
  VolumeX,
  Volume2,
  CircleHelp,
  ArrowLeft,
  Feather,
  Hand,
  ScanLine,
  Activity,
  ChevronUp,
  ChevronDown,
  Sparkles,
  Dices,
  ArrowUpRight,
  X,
  Trash2,
} from 'lucide'
import { featured, makeWorld, offlineDesign, parseEdit, type World } from './model'
import { list, remove } from './storage'
import { detect, plan, direct, paired, pair, unpair, planningTimeout, connectSpace, space } from './api'
import type { Game } from './world/runtime'

const icons = {
  Play,
  ChevronLeft,
  ChevronRight,
  Layers,
  VolumeX,
  CircleHelp,
  ArrowLeft,
  Feather,
  Hand,
  ScanLine,
  Activity,
  ChevronUp,
  ChevronDown,
  Sparkles,
  Dices,
  ArrowUpRight,
  X,
}
document
  .querySelectorAll<HTMLElement>('[data-i]')
  .forEach((el) => el.replaceWith(createElement(icons[el.dataset.i as keyof typeof icons])))
const $ = (id: string) => document.getElementById(id)!
const prompt = $('prompt') as HTMLInputElement,
  panel = $('panel') as HTMLDialogElement
const online = detect()
let index = 0,
  game: Game | undefined,
  launch: AbortController | undefined,
  timer = 0,
  hintTimer = 0,
  shuffle = 0,
  editing = false
function message(msg: string) {
  clearTimeout(timer)
  $('notice').textContent = msg
  $('notice').hidden = false
  timer = window.setTimeout(() => ($('notice').hidden = true), 4300)
}
function select(i: number) {
  index = (i + featured.length) % featured.length
  $('title').textContent = featured[index].design.name
  Array.from($('thumbs').children).forEach((el, j) => {
    el.setAttribute('aria-pressed', String(index === j))
    $('covers').children[j].classList.toggle('on', index === j)
  })
}
featured.forEach(({ design }, i) => {
  const cover = document.createElement('div'),
    b = document.createElement('button'),
    n = document.createElement('span')
  cover.className = 'cover'
  b.className = 'thumb'
  cover.style.backgroundImage = b.style.backgroundImage = 'url("/art/' + design.biome + '.png")'
  n.textContent = '0' + (i + 1)
  b.append(n)
  b.title = design.name
  b.setAttribute('aria-label', design.name)
  b.onclick = () => select(i)
  $('covers').append(cover)
  $('thumbs').append(b)
})
select(0)
$('prev').onclick = () => select(index - 1)
$('next').onclick = () => select(index + 1)
window.addEventListener('keydown', (e) => {
  if (game || launch || panel.open || document.activeElement === prompt) return
  if (e.key === 'ArrowLeft') select(index - 1)
  if (e.key === 'ArrowRight') select(index + 1)
})
function screen(playing: boolean) {
  document.body.classList.toggle('play', playing)
  $('home').hidden = playing
  $('game').hidden = !playing
  $('send').setAttribute('aria-label', playing ? 'Change world' : 'Create world')
  $('send').querySelector('span')!.textContent = playing ? 'Apply' : 'Create'
  $('shuffle').title = playing ? 'Suggest a change' : 'Surprise me'
  prompt.value = ''
  prompt.placeholder = playing
    ? 'Change this world…'
    : innerWidth < 600
      ? 'Describe a world…'
      : 'Describe a world you want to explore…'
  prompt.setAttribute('aria-label', playing ? 'Change this world' : 'Describe your world')
  $('stats').hidden = true
}
screen(false)
function setFly(f: boolean) {
  $('flight').classList.toggle('active', f)
  $('flight').querySelector('span')!.textContent = f ? 'Walk' : 'Fly'
}
async function enter(load: (signal: AbortSignal) => Promise<World>) {
  if (launch) return
  panel.close()
  prompt.blur()
  $('notice').hidden = true
  const controller = (launch = new AbortController())
  $('localNow').hidden = true
  $('busy').hidden = false
  $('task').textContent = 'Imagining your world…'
  let instance: Game | undefined
  try {
    const [world, { Game }] = await Promise.all([load(controller.signal), import('./world/runtime')])
    if (controller.signal.aborted) return
    $('task').textContent = 'Building terrain…'
    instance = new Game(world, {
      message,
      fly: setFly,
      status: (text) => ($('status').textContent = text),
    })
    await instance.init()
    if (controller.signal.aborted) {
      instance.stop()
      return
    }
    game = instance
    $('scan').classList.toggle('active', world.ai)
    $('scan').setAttribute('aria-pressed', String(world.ai))
    screen(true)
    $('worldName').textContent = world.design.name
    $('status').textContent =
      (game.gpu ? 'WebGPU' : 'WebGL 2') + ' · ' + (world.ai ? 'Preparing scans' : 'Local world')
    $('hint').hidden = !!world.atlas
    if (world.atlas) message(world.atlas.summary)
    clearTimeout(hintTimer)
    hintTimer = window.setTimeout(() => ($('hint').hidden = true), 7200)
    void game.persist()
  } catch (e) {
    instance?.stop()
    if (!controller.signal.aborted) {
      console.error(e)
      message('Unable to start 3D. Enable hardware acceleration and try again.')
    }
  } finally {
    if (controller === launch) {
      launch = undefined
      $('busy').hidden = true
    }
  }
}
$('cancel').onclick = () => {
  launch?.abort()
  launch = undefined
  $('busy').hidden = true
}
$('explore').onclick = () => enter(async () => makeWorld(featured[index].prompt, featured[index].design))
$('exit').onclick = () => {
  if (!game) return
  const old = game
  game = undefined
  old.stop()
  screen(false)
  old.persist().then((ok) => {
    if (ok) message('Returned to gallery · Saved in My worlds')
  })
}
$('flight').onclick = () => game?.toggleFly()
$('interact').onclick = () => game?.interact()
$('scan').onclick = () => {
  const scan = game?.dreamer
  if (!scan) return
  scan.toggle()
  $('scan').classList.toggle('active', scan.enabled)
  $('scan').setAttribute('aria-pressed', String(scan.enabled))
}
$('perf').onclick = () => {
  if (game) {
    game.stats = !game.stats
    $('stats').hidden = !game.stats
  }
}
const ideas = [
  'Golden meadow with a tower at sunset',
  'A railway tunnel in Chinsurah at dusk',
  'A lighthouse and a fishing boat beside a fjord',
  'A windmill above rice terraces',
  'A frozen observatory under a solar eclipse',
  'A tropical archipelago of stone bridges at sunset',
  'A Japanese forest of pink blossoms and lanterns at midnight',
  'Pyramids on a desert moon with a red sunset',
  'A storm rolling over a valley of towering pines',
]
const edits = [
  'Make it rain at sunset',
  'Reverse gravity',
  'Flood the valley',
  'Summon a glowing orb',
  'Turn day into night',
  'Rebuild the landmark',
  'Clear the skies and make it day',
]
$('shuffle').onclick = () => {
  const choices = game ? edits : ideas
  prompt.value = choices[shuffle++ % choices.length]
  prompt.focus()
}
$('composer').onsubmit = async (e) => {
  e.preventDefault()
  const text = prompt.value.trim()
  if (!text) {
    prompt.focus()
    message(game ? 'Try “Make it snow”' : 'Describe a place or use the dice for an idea')
    return
  }
  if (!game) {
    await enter(async (signal) => {
      if (paired() || (await online)) {
        try {
          const local = new AbortController()
          $('localNow').hidden = false
          $('localNow').onclick = () => local.abort()
          const timeout = AbortSignal.timeout(planningTimeout())
          const done = AbortSignal.any([signal, local.signal, timeout])
          $('task').textContent = paired() ? 'EKA-1 is planning your world…' : 'Connecting to EKA-1…'
          const design = await plan(text, done)
          return compose(makeWorld(text, design, true), design.cues)
        } catch {
          if (!signal.aborted) message('Playing locally · Scan for Gaussian detail')
        } finally {
          if (!signal.aborted) {
            $('localNow').onclick = null
            $('localNow').hidden = true
          }
        }
      } else message('Local generation')
      return compose(makeWorld(text, offlineDesign(text)))
    })
    return
  }
  if (editing) return
  const session = game
  editing = true
  prompt.blur()
  $('send').setAttribute('disabled', '')
  try {
    let op = parseEdit(text)
    const asset = assetForEdit(text)
    if (asset && op.broken === undefined && session.world.version === 3) {
      delete op.spawn
      op.asset = asset
    }
    if (!Object.keys(op).length && (paired() || (await online))) {
      if (paired()) message('EKA-1 is planning this change…')
      try {
        op = await direct(session.world, text, session.events.signal)
      } catch {
        message('Director unavailable · Using local commands')
      }
    }
    if (game !== session) return
    if (!Object.keys(op).length) {
      message('Try changing weather, time, gravity, water level or adding a tree.')
      return
    }
    game.edit(op, text)
    prompt.value = ''
    $('hint').hidden = true
    message(
      'World updated · ' +
        Object.values(op)
          .map((v) => (typeof v === 'string' ? v : text))
          .join(' · '),
    )
  } finally {
    editing = false
    $('send').removeAttribute('disabled')
  }
}
function modal(title: string) {
  document.exitPointerLock?.()
  $('panelTitle').textContent = title
  $('content').replaceChildren()
  panel.showModal()
}
$('close').onclick = () => panel.close()
panel.onclick = (e) => {
  if (
    e.target === panel &&
    !(
      e.clientX >= panel.offsetLeft &&
      e.clientX <= panel.offsetLeft + panel.offsetWidth &&
      e.clientY >= panel.offsetTop &&
      e.clientY <= panel.offsetTop + panel.offsetHeight
    )
  )
    panel.close()
}
$('help').onclick = async () => {
  modal('Exploring Godus')
  $('content').innerHTML =
    '<p><b>Start a world</b><br>Choose a featured scene or describe a new one. Cover art previews each setting. The 3D landscape and splatted tree crowns grow as you explore.</p><p><b>Move</b><br>Drag to look or double click to capture the mouse. Use WASD to walk, Shift to sprint and F to fly. Space rises and Q descends. On touch screens use the joystick and arrows.</p><p><b>Interact</b><br>Press E to throw a stone, or use it near the main landmark to shatter it. Press Enter to type a change. Try “Flood the valley”, “बारिश करो” or “রাত হোক”.</p><p><b>Gaussian detail</b><br>Scan fits splats to visible surfaces in this browser. Overlapping cameras confirm details as you move. Pulse counts the fused surfaces. Toggle Scan again to hide the layer.</p><p><b>My worlds</b><br>Worlds autosave in this browser. Use the arrow to return to the gallery. The pulse icon shows performance.</p>'
  const p = document.createElement('p')
  p.textContent = space()
    ? 'EKA-1 via Hugging Face · ' + space()
    : paired()
      ? 'Paired with a private EKA-1 host. The host can read custom prompts and unrecognized edits.'
      : (await online)
        ? 'EKA-1 enabled. The Director receives custom prompts and edits that local commands cannot handle. Scans stay in this browser.'
        : 'Local mode. Worlds use seed-based terrain, procedural architecture and local commands. The EKA-1 notebook can also create a playable world link.'
  const link = document.createElement('a')
  link.href =
    'https://colab.research.google.com/github/saptarshihalder/Godus/blob/main/research/EKA-1.ipynb'
  link.textContent = 'Open EKA-1 in Colab'
  link.rel = 'noopener noreferrer'
  link.target = '_blank'
  link.style.color = 'inherit'
  const setup = document.createElement('a')
  setup.href = 'https://github.com/saptarshihalder/Godus/blob/main/research/HOSTING.md'
  setup.textContent = 'Connect your own EKA-1'
  setup.rel = link.rel
  setup.target = link.target
  setup.style.color = 'inherit'
  $('content').append(p, setup, document.createElement('br'), link)
  if (paired()) $('content').append(document.createElement('br'), disconnectButton())
}
async function library() {
  const root = $('content')
  root.replaceChildren()
  try {
    const saved = await list()
    if (!saved.length) {
      root.textContent = 'Your worlds will appear here as you explore. Saves stay in this browser.'
      return
    }
    for (const w of saved) {
      const row = document.createElement('div'),
        resume = document.createElement('button'),
        del = document.createElement('button'),
        img = document.createElement('img'),
        title = document.createElement('span'),
        meta = document.createElement('small')
      row.className = 'row save'
      resume.className = 'resume'
      del.className = 'circle'
      del.append(createElement(Trash2))
      del.setAttribute('aria-label', 'Delete ' + w.design.name)
      title.textContent = w.design.name
      meta.textContent =
        new Date(w.updated).toLocaleDateString() +
        ' · ' +
        w.events.length +
        (w.events.length === 1 ? ' edit' : ' edits')
      img.src =
        '/art/' +
        (featured.find((x) => x.design.biome === w.design.biome)?.design.biome ?? 'rift') +
        '.png'
      img.alt = ''
      title.append(meta)
      resume.append(img, title)
      row.append(resume, del)
      root.append(row)
      resume.onclick = () => enter(async () => w)
      del.onclick = async () => {
        if (confirm('Delete “' + w.design.name + '” and all its saved views?')) {
          await remove(w.id)
          library()
        }
      }
    }
  } catch {
    root.textContent = 'Allow site storage in your browser to access saved worlds.'
  }
}
$('library').onclick = () => {
  modal('My worlds')
  library()
}
let sound: AudioContext | undefined
$('audio').onclick = async () => {
  if (sound) {
    await sound.close()
    sound = undefined
  } else {
    sound = new AudioContext()
    for (const hz of [110, 164.81, 220.4, 329.6, 440.5]) {
      const voice = sound.createOscillator(),
        amp = sound.createGain(),
        lfo = sound.createOscillator(),
        mod = sound.createGain()
      voice.frequency.value = hz
      amp.gain.value = 0.009
      lfo.frequency.value = hz * 0.00045
      mod.gain.value = 0.008
      lfo.connect(mod).connect(amp.gain)
      voice.connect(amp).connect(sound.destination)
      voice.start()
      lfo.start()
    }
    await sound.resume()
  }
  $('audio').replaceChildren(createElement(sound ? Volume2 : VolumeX))
  $('audio').setAttribute('aria-label', sound ? 'Mute sound' : 'Enable sound')
}

// Reproducible, playable views use the normal world and edit pipeline.
// Links can only choose a local scene. They never submit prompts or start scans.
const scene = new URL(location.href).searchParams.get('scene')
function disconnectButton() {
  const button = document.createElement('button')
  button.className = 'pill'
  button.textContent = 'Disconnect EKA-1'
  button.onclick = () => {
    unpair()
    $('connection').hidden = true
    panel.close()
    message('EKA-1 disconnected')
  }
  return button
}

const hf = location.hash.startsWith('#hf=')
if (hf || location.hash.startsWith('#eka=')) {
  const key = location.hash.slice(hf ? 4 : 5)
  history.replaceState(history.state, '', location.pathname + location.search)
  modal(hf ? 'EKA-1 on Hugging Face' : 'Connect to EKA-1')
  const info = document.createElement('p')
  info.textContent = hf
    ? 'Connect only to a Space you trust. Your browser will send world prompts and unrecognized edits directly to ' +
      key.slice(0, 80) +
      '. Scans stay on this device. Reload to disconnect.'
    : 'Connect only if you started this host or trust its owner. It receives your world prompts and unrecognized edits through Cloudflare. Scans stay on your device. Reload to disconnect.'
  const connect = document.createElement('button')
  connect.className = 'primary'
  connect.textContent = 'Connect for this tab'
  connect.onclick = async () => {
    connect.disabled = true
    try {
      connect.textContent = 'Connecting…'
      if (hf) await connectSpace(key)
      else await pair(key)
      if (!panel.open || !connect.isConnected) {
        unpair()
        return
      }
      panel.close()
      const indicator = $('connection')
      indicator.replaceChildren(disconnectButton())
      indicator.hidden = false
      message('EKA-1 connected · Describe a world')
    } catch {
      connect.textContent = 'Try again'
      info.textContent = hf
        ? 'The Space may be asleep or unavailable. Check its status on Hugging Face.'
        : 'Could not reach your EKA-1 host. Check that it is running and open the latest pairing link.'
      connect.disabled = false
    }
  }
  $('content').append(info, connect)
} else if (location.hash.startsWith('#plan=')) {
  const imported = fromPlan(location.hash)
  history.replaceState(history.state, '', location.pathname + location.search)
  if (imported) void enter(async () => imported)
  else message('Invalid world plan · Try creating a new world')
} else if (scene === 'meadow' || scene === 'bazaar' || scene === 'chinsurah') {
  const id = 'scene-' + scene
  void enter(async () => {
    const saved = (await list().catch(() => [])).find((w) => w.id === id)
    if (saved) return saved
    if (scene === 'chinsurah') {
      const prompt = 'A tunnel in Chinsurah at dusk'
      return { ...compose(makeWorld(prompt, offlineDesign(prompt))), id }
    }
    const text = 'Golden meadow with a tower at sunset'
    if (scene === 'meadow') return { ...makeWorld(text, offlineDesign(text)), id }
    const bazaar = makeWorld('Kala Bazaar', {
      name: 'Kala Bazaar',
      biome: 'ember',
      landmark: 'spire',
      motifs: ['gate', 'dome', 'bridge'],
      light: 'dusk',
      weather: 'mist',
      accent: '#ef7a3a',
      foliage: 0.62,
      relief: 1.2,
    })
    return { ...bazaar, id, seed: 181716 }
  })
  // Reloading the gallery after leaving should not re-open the example.
  const url = new URL(location.href)
  url.searchParams.delete('scene')
  history.replaceState(history.state, '', url)
}
