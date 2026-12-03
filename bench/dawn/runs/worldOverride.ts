// The world's settings a run sets over a page's own (#1598): `--world '<json>'`, an object of the
// world's public accessors — `{"indirectLight":{…},"reflections":{…}}` —, written once the page's
// own script has run, before the warm-up: one variant of the variants' own mechanism
// (`variants.ts`), so a setting read only as the session opens is refused by name (use
// `BENCH_WORLD`), and each written is read back, one not taken refused by name; every setting of a
// family checked to be that family's. One play, or a side of an A/B (`../report/abSides.ts`: a side
// that is an object is an override of the run's engine).
import {
  familyOfSetting,
  memberOf,
} from '../../../packages/sdk-core/src/runtime/settingFamilies.ts'
import { applyVariant, baselineOf, checkVariants } from './variants.ts'

/** The world's settings an override writes, by accessor. */
export type WorldOverride = Record<string, unknown>

const refuse = (text: string): never => {
  throw new Error(`BENCH_WORLD_OVERRIDE: ${text}`)
}

/** Whether a word names an override (a JSON object) rather than a checkout or a commit. */
export const namesOverride = (word: string) => word.trimStart().startsWith('{')

/** `text`, an override as JSON: an object, each member's settings checked to be its family's. */
export function readOverride(text: string): WorldOverride {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return refuse(`${text}: not JSON`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    refuse(`${text}: an object of the world's settings, by accessor`)
  for (const [accessor, settings] of Object.entries(parsed as WorldOverride)) {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings))
      refuse(`world.${accessor}: an object of its settings`)
    for (const name of Object.keys(settings as object)) {
      const family = familyOfSetting(name)
      const member = family && memberOf(family)
      if (member !== accessor)
        refuse(
          `world.${accessor} has no setting ${name}${member ? ` (it is world.${member}'s)` : ''}`,
        )
    }
  }
  // A setting the session reads as it opens is refused, as a variant's is (`checkVariants`).
  checkVariants([asVariant(parsed as WorldOverride)])
  return parsed as WorldOverride
}

/** `override` as the variants' mechanism plays it. */
const asVariant = (override: WorldOverride) => ({
  name: 'world override',
  world: override as Record<string, Record<string, unknown>>,
})

/** Writes `override` into `world`, its page's script over, each setting read back — a family the
 *  world has no setter for, a setting it lacks or one not taken refused by name
 *  (`BENCH_VARIANTS`). The line a play says it in, with what the world holds after. */
export function applyOverride(world: object, override: WorldOverride) {
  const variant = asVariant(override)
  const before = baselineOf(world, [variant])
  applyVariant(world, before, null, variant)
  const held = Object.fromEntries(
    Object.entries(override).map(([family, settings]) => [
      family,
      Object.fromEntries(
        Object.keys(settings as object).map((name) => [
          name,
          (world as Record<string, Record<string, unknown>>)[family][name],
        ]),
      ),
    ]),
  )
  return `world override after the page's script: ${JSON.stringify(override)}; the world holds ${JSON.stringify(held)} (before: ${JSON.stringify(before)})`
}
