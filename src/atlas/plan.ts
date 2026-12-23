import { landscapes, recipes, settings, structures, type Terrain } from './catalog'
import type { Design, World } from '../model'

export type Atlas = {
  subjects: string[]
  terrain: Terrain
  place?: string
  classic?: Design['landmark']
  interpretation: boolean
  summary: string
}

const places = [
  [
    'Chinsurah',
    'chinsurah|chinsura|chuchura|chunchura|chunchura hooghly|চুঁচুড়া|চুচুড়া|चिनसुरा',
    'river town',
    'bengal',
  ],
  [
    'Bengal',
    'bengal|hooghly|kolkata|calcutta|howrah|chandannagar|বাংলা|হুগলি|কলকাতা|कोलकाता',
    'river town',
    'bengal',
  ],
  ['Himalayas', 'darjeeling|shimla|kathmandu|gangtok|manali|दार्जिलिंग', 'mountain village', 'alpine'],
  ['Alpine', 'switzerland|zermatt|innsbruck|chamonix', 'mountain village', 'alpine'],
  ['Delta', 'dhaka|khulna|bangladesh|ঢাকা', 'delta', 'bengal'],
  ['Arid', 'jaipur|jaisalmer|rajasthan|cairo|giza|marrakech', 'desert town', 'sandstone'],
  ['Canals', 'venice|amsterdam|bruges', 'canal', 'canal'],
  ['Coast', 'goa|mumbai|chennai|kochi|rio de janeiro|sydney|singapore', 'port city', 'coast'],
  ['City', 'london|new york|manhattan|tokyo|seoul|delhi|paris|shanghai', 'city', 'city'],
  ['Tropics', 'bali|maldives|hawaii|andaman|lakshadweep', 'island', 'coast'],
  ['Old town', 'kyoto|varanasi|prague|udaipur', 'old town', 'old'],
]
const classicNames: [string, Design['landmark']][] = [
  ['ring|portal|stargate', 'ring'],
  ['spire|tower|মিনার|टावर', 'spire'],
  ['torii|shrine|temple|gate', 'gate'],
  ['dome|observatory|planetarium dome', 'dome'],
  ['pyramid|ziggurat', 'pyramid'],
  ['bridge|সেতু|पुल', 'bridge'],
  ['giant tree|world tree|ancient tree|yggdrasil', 'tree'],
]
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()

// Token sequences avoid matches such as "port" in "teleport". Prefer the
// longest phrase at each position, and keep separate hits in reading order.
function index<T>(entries: [string, T][]) {
  const dict = new Map<string, T>()
  let longest = 1
  for (const [names, entry] of entries) {
    for (const name of names.split('|')) {
      const s = normalize(name)
      longest = Math.max(longest, s.split(' ').length)
      dict.set(s, entry)
      if (/[a-z]$/.test(s) && !s.endsWith('s')) {
        const plural = /[^aeiou]y$/.test(s)
          ? s.slice(0, -1) + 'ies'
          : s + (/(sh|ch|x)$/.test(s) ? 'es' : 's')
        if (!dict.has(plural)) dict.set(plural, entry)
      }
    }
  }
  return (text: string) => {
    const words = normalize(text).split(' ')
    const hits: T[] = []
    for (let i = 0; i < words.length; i++) {
      for (let n = Math.min(words.length - i, longest); n > 0; n--) {
        const hit = dict.get(words.slice(i, i + n).join(' '))
        if (hit === undefined) continue
        const context = words.slice(Math.max(0, i - 3), i).join(' ')
        if (
          !/\b(no|without|except|avoid|not)(?: a| an| any| the)?$/.test(context) &&
          !hits.includes(hit)
        )
          hits.push(hit)
        i += n - 1
        break
      }
    }
    return hits
  }
}
type Target = { asset: string } | { classic: Design['landmark'] }
const objects = index<Target>([
  ...classicNames.map(([names, classic]): [string, Target] => [names, { classic }]),
  ...recipes.map((r) => [r.words.join('|'), { asset: r.id }] as [string, Target]),
])
const terrainHits = index<Terrain>(landscapes.map((t) => [t.words.join('|'), t]))
const placeHits = index<string[]>(places.map((p) => [p[1], p]))

export function assetForEdit(text: string) {
  const target = objects(text)[0]
  return target && 'asset' in target ? target.asset : undefined
}

function defaultSetting(id: string, design: Design) {
  const family = structures.get(id)?.family
  if (family === 'waterside') return 'river'
  if (family === 'factory') return 'industrial district'
  if (family === 'home' || family === 'shop') return 'village'
  if (family === 'crossing') return 'river'
  return {
    rift: 'valley',
    isles: 'island',
    bloom: 'cherry forest',
    ember: 'desert',
    frost: 'snowfield',
  }[design.biome]
}

// Both text entry paths share this step. A planner may suggest vocabulary
// for paraphrases, but cannot replace an explicitly recognized subject.
export function compose(world: World, hints: string[] = []): World {
  const text = world.prompt
  const typed = objects(text)
  const place = placeHits(text)[0]
  const targets = typed.length ? typed : objects(hints.join(' / '))
  const subject = targets[0]
  const classic = subject && 'classic' in subject ? subject.classic : undefined
  const subjects = targets.flatMap((t) => ('asset' in t ? [t.asset] : [])).slice(0, classic ? 2 : 3)
  const stated = terrainHits(text)[0]
  const inferred = terrainHits(hints.join(' / '))[0]
  const key = place?.[2] ?? inferred?.id ?? defaultSetting(subjects[0], world.design)
  const terrain = stated ?? settings.get(key) ?? settings.get('valley')!
  const urban = terrain.form === 'town'
  const design = {
    ...world.design,
    biome: terrain.biome,
    foliage: terrain.trees / 100,
    relief: Math.max(0.2, Math.min(2, terrain.relief / 100)),
  }
  if (place?.[0] === 'Chinsurah' && !/chinsurah/i.test(design.name))
    design.name = design.name.slice(0, 36) + ' · Chinsurah'
  if (classic) design.landmark = classic
  if (place?.[3] === 'bengal') design.accent = '#cd6839'
  const interpretation = !!place || (!typed.length && !stated) || (!typed.length && !!subjects.length)
  const prefix = place ? place[0] + ' inspired' : interpretation ? 'Approximation' : ''
  const summary = [prefix, classic, ...subjects, terrain.id].filter(Boolean).join(' · ')
  return {
    ...world,
    design,
    atlas: {
      subjects,
      classic,
      terrain,
      place: place?.[3] ?? (urban ? 'town' : undefined),
      interpretation,
      summary,
    },
  }
}
