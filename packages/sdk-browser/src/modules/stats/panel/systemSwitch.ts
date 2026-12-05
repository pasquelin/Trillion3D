import type { ModuleOption } from '../../../../../sdk-core/src/modules/descriptor.ts'
import { pageWordsOf, type PageWords } from '../../../session/world/pageWords.ts'
import {
  systemOn,
  type EffectPart,
  type PanelSystem,
  type SettingsSwitch,
  type SystemsWorld,
} from './systems.ts'

/** What the page itself held of a system before the panel first wrote it: its module's word, its
 *  effect part's entry and the effects' whole word, or each of its settings, by name. */
type Held = ReadonlyMap<string, unknown>

/** What the panel keeps by world and by system (`Held`): given back at the next click, then
 *  forgotten. */
const keptBy = new WeakMap<object, Map<string, Held>>()

/** The panel's keep of `world`, made at its first write. */
function keptOf(world: SystemsWorld) {
  let kept = keptBy.get(world)
  if (!kept) keptBy.set(world, (kept = new Map()))
  return kept
}

/** The page's own words on `world` (`pageWordsOf`); a world no `createWorld` made holds none. */
const NONE: PageWords = { setting: () => undefined, module: () => undefined }
const wordsOf = (world: SystemsWorld) => pageWordsOf(world) ?? NONE

/** The effects' word as an object of parts: a copy of it where it is one, else empty. */
const partsOf = (word: ModuleOption): Record<string, unknown> =>
  word && typeof word === 'object' ? { ...word } : {}

/** What the page holds of `part`: its entry of the effects' word, and the whole word as the page
 *  held it before the panel wrote any part (`kept`, another part's keep, else the word now). */
function heldPart(words: PageWords, part: EffectPart, kept: Map<string, Held>): Held {
  const now = words.module('effects')
  const before = [...kept.values()].find((held) => held.has('whole'))
  return new Map([
    ['entry', partsOf(now)[part]],
    ['whole', before ? before.get('whole') : now],
  ])
}

/** The effects' word given back for `part`: its entry as `held` had it; once no entry is left, the
 *  whole word the page held, or none. */
function restorePart(world: SystemsWorld, part: EffectPart, held: Held) {
  const modules = world.modules!
  const parts = partsOf(wordsOf(world).module('effects'))
  const entry = held.get('entry')
  if (entry === undefined) delete parts[part]
  else parts[part] = entry
  if (Object.keys(parts).length) return modules.set('effects', parts as ModuleOption)
  const whole = held.get('whole') as ModuleOption
  if (whole === undefined) modules.clear('effects')
  else modules.set('effects', typeof whole === 'object' ? {} : whole)
}

/** The settings of `settings` as the page held them (`held`), each none it held cleared. */
const restoreSettings = (world: SystemsWorld, settings: SettingsSwitch, held: Held) =>
  settings.write(
    world,
    Object.fromEntries(Object.keys(settings.off).map((name) => [name, held.get(name) ?? null])),
  )

/** What the page holds now of `system` (`Held`), the panel's other keeps of `world` beside. */
function heldOf({ switch: on }: PanelSystem, world: SystemsWorld, kept: Map<string, Held>): Held {
  const words = wordsOf(world)
  if ('module' in on) return new Map([[on.module, words.module(on.module)]])
  if ('part' in on) return heldPart(words, on.part, kept)
  return new Map(Object.keys(on.settings.off).map((name) => [name, words.setting(name)]))
}

/** Gives `system` back to what the page held of it (`held`). */
function restore({ switch: on }: PanelSystem, world: SystemsWorld, held: Held) {
  if ('module' in on) {
    const word = held.get(on.module) as ModuleOption
    if (word === undefined) world.modules!.clear(on.module)
    else world.modules!.set(on.module, word)
  } else if ('part' in on) restorePart(world, on.part, held)
  else restoreSettings(world, on.settings, held)
}

/** Writes `system` on or off (`asked`) at the page's priority: its module's word, its effect part's
 *  entry in the effects' word, or its settings' values on or off. */
function write({ switch: on }: PanelSystem, world: SystemsWorld, asked: boolean) {
  if ('module' in on) world.modules!.set(on.module, asked)
  else if ('part' in on) {
    const parts = partsOf(wordsOf(world).module('effects'))
    parts[on.part] = asked
    world.modules!.set('effects', parts as ModuleOption)
  } else on.settings.write(world, { ...(asked ? on.settings.on : on.settings.off) })
}

/**
 * Turns `system` on or off in `world` as the viewer asks (`asked`), at the page's priority: what
 * the panel wrote of it before is first given back as the page held it — its own word, its own
 * values, or none —; where the system still does not stand as asked (off by default, or held off by
 * the scene or the quality), what the page holds is kept, and its value on or off written.
 */
export function switchSystem(system: PanelSystem, world: SystemsWorld, asked: boolean) {
  const kept = keptOf(world)
  const held = kept.get(system.id)
  if (held) {
    kept.delete(system.id)
    restore(system, world, held)
    if (systemOn(system, world) === asked) return
  }
  kept.set(system.id, heldOf(system, world, kept))
  write(system, world, asked)
}
