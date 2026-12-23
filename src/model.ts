import { structures } from './atlas/catalog'
import { z } from 'zod'
import type { Atlas } from './atlas/plan'
export const biome = z.enum(['rift', 'bloom', 'ember', 'frost', 'isles'])
export const light = z.enum(['day', 'dusk', 'night', 'eclipse'])
export const weather = z.enum(['clear', 'rain', 'snow', 'mist'])
export const landmark = z.enum(['ring', 'gate', 'dome', 'spire', 'pyramid', 'bridge', 'tree'])
export const layout = z.object({
  name: z.string().min(1).max(48),
  biome,
  light,
  weather,
  landmark,
  foliage: z.number().min(0).max(1),
  relief: z.number().min(0.2).max(2),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  motifs: z.array(landmark).min(1).max(5),
})
// Optional concrete nouns let the cloud planner describe things outside
// the original seven families. The browser resolves them through a closed catalogue.
export const plannedLayout = layout.extend({
  cues: z.array(z.string().min(1).max(64)).max(6).optional(),
})
export const operation = z
  .object({
    light: light.optional(),
    weather: weather.optional(),
    gravity: z.enum(['reverse', 'normal', 'low']).optional(),
    flood: z.boolean().optional(),
    broken: z.boolean().optional(),
    asset: z.enum([...structures.keys()]).optional(),
    spawn: z.enum([...landmark.options, 'orb', 'flock', 'rock', 'lantern']).optional(),
  })
  .strict()
  .refine((o) => Object.keys(o).length > 0)
export type Design = z.infer<typeof layout>
export type Edit = z.infer<typeof operation>
export type Pose = { x: number; y: number; z: number; yaw: number; pitch: number; fly: boolean }
export type EventLog = { at: number; prompt: string; op: Edit; where: Pose }
export type World = {
  version: 1 | 2 | 3
  atlas?: Atlas
  id: string
  seed: number
  prompt: string
  design: Design
  created: number
  updated: number
  pose?: Pose
  events: EventLog[]
  ai: boolean
}
export const featured = [
  {
    name: 'The Rift',
    biome: 'rift',
    prompt:
      'A suspended stone ring over a lush valley of floating islands, ancient ruins and waterfalls',
    light: 'day',
    landmark: 'ring',
    accent: '#ffb750',
    motifs: ['bridge', 'spire', 'ring'],
    foliage: 0.82,
    relief: 1.2,
  },
  {
    name: 'Ember Reach',
    biome: 'ember',
    prompt: 'An abandoned brass observatory overlooking a red desert canyon on a moon of Saturn',
    light: 'dusk',
    landmark: 'dome',
    accent: '#ffab57',
    motifs: ['dome', 'spire', 'pyramid'],
    foliage: 0.04,
    relief: 1.35,
  },
  {
    name: 'Moonveil',
    biome: 'bloom',
    prompt: 'A lantern festival among cherry blossom trees by a lakeside shrine under a midnight sky',
    light: 'night',
    landmark: 'gate',
    accent: '#ff9767',
    motifs: ['gate', 'tree', 'bridge'],
    foliage: 1,
    relief: 0.7,
  },
].map((o) => ({ design: layout.parse({ ...o, weather: 'clear' }), prompt: o.prompt }))
export function hash(s: string) {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}
export function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
}
export function makeWorld(prompt: string, design: Design, ai = false): World {
  const now = Date.now()
  return {
    version: 3,
    id: crypto.randomUUID(),
    seed: hash(prompt),
    prompt,
    design,
    created: now,
    updated: now,
    events: [],
    ai,
  }
}
export function parseEdit(input: string): Edit {
  const p = input.toLowerCase(),
    e: Edit = {}
  if (/clear|sunny|stop (rain|snow)|साफ|পরিষ্কার|বৃষ্টি বন্ধ/.test(p)) e.weather = 'clear'
  else if (/\brain|storm|monsoon|बारिश|वर्षा|বৃষ্টি/.test(p)) e.weather = 'rain'
  else if (/snow|blizzard|बर्फ|তুষার|বরফ/.test(p)) e.weather = 'snow'
  else if (/fog|mist|कोहरा|কুয়াশা/.test(p)) e.weather = 'mist'
  if (/eclipse|ग्रहण|গ্রহণ/.test(p)) e.light = 'eclipse'
  else if (/sunset|dusk|evening|sunrise|सूर्यास्त|शाम|সূর্যাস্ত|সন্ধ্যা/.test(p)) e.light = 'dusk'
  else if (/night|midnight|dark|रात|রাত/.test(p)) e.light = 'night'
  else if (/day|noon|morning|दिन|सुबह|দিন|সকাল/.test(p)) e.light = 'day'
  if (/reverse|invert|antigravity|उलट|उल्टा|উল্ট/.test(p)) e.gravity = 'reverse'
  else if (/low gravity|zero gravity|हल्का|হালকা/.test(p)) e.gravity = 'low'
  else if (/normal gravity|restore gravity|सामान्य|স্বাভাবিক/.test(p)) e.gravity = 'normal'
  if (/drain|recede|lower.*water|पानी घट|জল কম/.test(p)) e.flood = false
  else if (/flood|raise.*water|बाढ़|বন্যা/.test(p)) e.flood = true
  if (/break|destroy|shatter|तोड़|ভেঙ/.test(p)) e.broken = true
  else if (/rebuild|repair|पुनर्निर्माण|মেরামত/.test(p)) e.broken = false
  if (e.broken === undefined) {
    const objects: [RegExp, Edit['spawn']][] = [
      [/bird|flock|पक्षी|পাখি/, 'flock'],
      [/lantern|लालटेन|ফানুস/, 'lantern'],
      [/orb|sphere|गोला|গোলক/, 'orb'],
      [/rocks?|boulder|पत्थर|পাথর/, 'rock'],
      [/tree|पेड़|গাছ/, 'tree'],
      [/bridge|पुल|সেতু/, 'bridge'],
      [/tower|spire|मीनार|টাওয়ার/, 'spire'],
      [/\bring\b|portal|वलय|বলয়/, 'ring'],
      [/pyramid|পিরামিড|पिरामिड/, 'pyramid'],
      [/dome|गुंबद|গম্বুজ/, 'dome'],
      [/gate|द्वार|দরজা/, 'gate'],
    ]
    const item = objects.find(([re]) => re.test(p))
    if (item) e.spawn = item[1]
  }
  return e
}
export function offlineDesign(prompt: string): Design {
  const p = prompt.toLowerCase(),
    op = parseEdit(p),
    r = random(hash(prompt))
  const b = /desert|mars|canyon|dune|sand|volcan/.test(p)
    ? 'ember'
    : /snow|\bice\b|arctic|frozen|winter|alpine|glacier|tundra/.test(p)
      ? 'frost'
      : /sakura|japan|cherry|lantern|neon|temple/.test(p)
        ? 'bloom'
        : /island|archipelago|ocean|\bsea\b|beach|tropical/.test(p)
          ? 'isles'
          : 'rift'
  // Landmarks take priority over scenery ("observatory among pine trees").
  const nouns: [RegExp, Design['landmark']][] = [
    [/observator|planetarium|dome|rotunda|palace|mosque/, 'dome'],
    [/pyramid|ziggurat/, 'pyramid'],
    [/torii|shrine|temple|gate/, 'gate'],
    [/portal|\bring\b|stargate/, 'ring'],
    [/spire|tower|lighthouse|castle|cathedral/, 'spire'],
    [/viaduct|bridge|aqueduct/, 'bridge'],
    [/giant tree|world tree|ancient tree|yggdrasil/, 'tree'],
  ]
  const subject = nouns
    .map(([re, kind]) => ({ at: p.search(re), kind }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)[0]
  const lm = landmark.safeParse(subject?.kind ?? op.spawn)
  const template = featured.find((x) => x.design.biome === b)?.design ?? featured[0].design
  // The local planner has no text model. Give even unrecognized prompts a
  // reproducible composition within the biome, without replacing an explicit subject.
  const motifs: Record<Design['biome'], Design['motifs']> = {
    rift: ['ring', 'bridge', 'spire', 'tree'],
    frost: ['dome', 'gate', 'bridge', 'spire'],
    isles: ['bridge', 'spire', 'gate', 'tree'],
    ember: ['pyramid', 'spire', 'dome', 'gate'],
    bloom: ['gate', 'tree', 'bridge', 'spire'],
  }
  const options = motifs[b]
  const main = lm.success ? lm.data : options[hash('arrival/' + prompt) % options.length]
  const accents: [RegExp, string][] = [
    [/\b(blue|sapphire|azure)\b/, '#458ee8'],
    [/\b(green|emerald|jade)\b/, '#40cf90'],
    [/\b(red|crimson|scarlet)\b/, '#f45239'],
    [/\b(purple|violet|amethyst)\b/, '#a977f0'],
    [/\b(rose|pink|coral)\b/, '#fb81a1'],
  ]
  const accent = accents.find(([re]) => re.test(p))?.[1]
  return {
    ...template,
    name:
      prompt
        .split(/\s+(?:with|among|under|surrounded|beneath|at|over|beside|in)\s+/i)[0]
        .replace(/^(?:an?|the)\s+/i, '')
        .replace(/\b[a-z]/g, (c) => c.toUpperCase())
        .slice(0, 40)
        .trim() || 'Untitled',
    biome: b,
    landmark: main,
    motifs: options.filter((k) => k !== main),
    relief: /mountain|alpine|cliff/.test(p) ? 1.8 : 0.6 + r() * 0.8,
    foliage: /forest|jungle/.test(p) ? 1 : template.foliage,
    light: op.light ?? template.light,
    weather:
      op.weather === 'snow' && !/snowing|snowfall|storm|blizzard|flurr/.test(p)
        ? 'clear'
        : (op.weather ?? template.weather),
    accent: accent ?? (b === 'frost' ? '#ffc672' : template.accent),
  }
}
export function stateOf(w: World) {
  let s = {
    light: w.design.light,
    weather: w.design.weather,
    gravity: 'normal' as NonNullable<Edit['gravity']>,
    flood: false,
    broken: false,
  }
  for (const {
    op: { spawn, asset, ...edits },
  } of w.events)
    s = { ...s, ...edits }
  return s
}
