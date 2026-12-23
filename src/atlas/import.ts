import { z } from 'zod'
import { plannedLayout, makeWorld } from '../model'
import { compose } from './plan'

// The notebook link carries a prompt and a constrained plan, never an
// arbitrary save, remote URL, generation request, pose or event log.
const packet = z
  .object({
    prompt: z.string().trim().min(1).max(400),
    design: plannedLayout.strict(),
  })
  .strict()

export function fromPlan(fragment: string) {
  if (!fragment.startsWith('#plan=') || fragment.length > 16384) return
  try {
    const { prompt, design } = packet.parse(JSON.parse(decodeURIComponent(fragment.slice(6))))
    return compose(makeWorld(prompt, design, false), design.cues)
  } catch {
    return
  }
}
