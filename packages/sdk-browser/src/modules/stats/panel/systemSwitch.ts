import type { ModuleOption } from '../../../../../sdk-core/src/modules/descriptor.ts'
import { EFFECT_PARTS } from '../../../../../sdk-core/src/modules/effects/descriptor.ts'
import type { EngineModuleName } from '../../../../../sdk-core/src/modules/table.ts'
import { pageWordsOf, type PageWords } from '../../../session/world/pageWords.ts'
import {
  settingsOf,
  systemOn,
  type EffectPart,
  type PanelSystem,
  type SettingsSwitch,
  type SystemsWorld,
} from './systems.ts'

/** What the page itself held of a system before the panel first wrote it: its module's word, its
 *  effect part's entry and the effects' whole word, or each of its settings, by name. */
type Held = ReadonlyMap<string, unknown>

/** The page's own words on `world` (`pageWordsOf`); a world no `createWorld` made holds none. */
const NONE: PageWords = {
  setting: () => undefined,
  module: () => undefined,
  settingRevision: () => 0,
  moduleRevision: () => 0,
  gone: () => false,
}
const wordsOf = (world: SystemsWorld) => pageWordsOf(world) ?? NONE

/** The effects' word as an object of parts: a copy of it where it is one, else empty. */
const partsOf = (word: ModuleOption): Record<string, unknown> =>
  word && typeof word === 'object' ? { ...word } : {}

/** What the page holds of `part`: its entry of the effects' word, and the whole word as the page
 *  held it before the panel wrote any part, with whether the effects were off then (`kept`, another
 *  part's keep, else the word and the module now). */
function heldPart(world: SystemsWorld, part: EffectPart, kept: Kept): Held {
  const now = wordsOf(world).module('effects')
  const [another] = partsKept(kept)
  const before = another?.[1].held
  return new Map([
    ['entry', partsOf(now)[part]],
    ['whole', before ? before.get('whole') : now],
    ['off', before ? before.get('off') : !world.modules!.state('effects').enabled],
  ])
}

/** The page's word on module `name` written back: `word`, or none where it is none. */
const setOrClear = (world: SystemsWorld, name: EngineModuleName, word: ModuleOption) =>
  word === undefined ? world.modules!.clear(name) : world.modules!.set(name, word)

/** The effects' word given back for `part`: its entry as `held` had it; once no entry is left — or,
 *  the effects off before the panel, none on, the others' off its own (`write`) —, the whole word
 *  the page held, or none. */
function restorePart(world: SystemsWorld, part: EffectPart, held: Held) {
  const parts = partsOf(wordsOf(world).module('effects'))
  const entry = held.get('entry')
  if (entry === undefined) delete parts[part]
  else parts[part] = entry
  const left = Object.values(parts)
  if (left.length && !(held.get('off') && left.every((setting) => setting === false)))
    return world.modules!.set('effects', parts as ModuleOption)
  const whole = held.get('whole') as ModuleOption
  setOrClear(world, 'effects', typeof whole === 'object' ? {} : whole)
}

/** The settings of `settings` as the page held them (`held`), each none it held cleared. */
const restoreSettings = (world: SystemsWorld, settings: SettingsSwitch, held: Held) =>
  settings.write(
    world,
    Object.fromEntries(Object.keys(settings.off).map((name) => [name, held.get(name) ?? null])),
  )

/** The key a module's word is held under in `Held`, beside its settings' names. */
const MODULE = 'module'

/** What the page holds now of `system` (`Held`), the panel's other keeps of `world` beside: its
 *  module's word and each of its settings, or its effect part's. */
function heldOf({ switch: on }: PanelSystem, world: SystemsWorld, kept: Kept): Held {
  if ('part' in on) return heldPart(world, on.part, kept)
  const words = wordsOf(world)
  const held = new Map(
    Object.keys(on.settings?.off ?? {}).map((name) => [name, words.setting(name)]),
  )
  if ('module' in on) held.set(MODULE, words.module(on.module))
  return held
}

/** Gives `system` back to what the page held of it (`held`). */
function restore({ switch: on }: PanelSystem, world: SystemsWorld, held: Held) {
  if ('part' in on) return restorePart(world, on.part, held)
  if ('module' in on) setOrClear(world, on.module, held.get(MODULE) as ModuleOption)
  if (on.settings) restoreSettings(world, on.settings, held)
}

/** Writes `system` on or off (`asked`) at the page's priority: its module's word and its settings'
 *  values on or off, or its effect part's entry in the effects' word. A part turned on while the
 *  effects are off turns them on with it alone: every other part written off, never on by its
 *  default. */
function write({ switch: on }: PanelSystem, world: SystemsWorld, asked: boolean) {
  if ('part' in on) {
    const parts = partsOf(wordsOf(world).module('effects'))
    if (asked && !world.modules!.state('effects').enabled)
      for (const part of EFFECT_PARTS) parts[part] = false
    parts[on.part] = asked
    return world.modules!.set('effects', parts as ModuleOption)
  }
  if ('module' in on) world.modules!.set(on.module, asked)
  if (on.settings) on.settings.write(world, { ...(asked ? on.settings.on : on.settings.off) })
}

/** How many times the page's layer was written of `system`: its module's word and each of its
 *  settings, summed, or the effects' whole word for a part — each count only grows, so the sum
 *  moves at any write: what tells whether the page wrote since the panel, even the very word the
 *  panel left. */
function wordsNow({ switch: on }: PanelSystem, world: SystemsWorld) {
  const words = wordsOf(world)
  if ('part' in on) return words.moduleRevision('effects')
  let written = 'module' in on ? words.moduleRevision(on.module) : 0
  for (const name in settingsOf(on)?.off) written += words.settingRevision(name)
  return written
}

/** What the panel keeps of a system it wrote: what the page held before (`held`), and how many
 *  times the page's layer was written once the panel wrote (`wrote`, `wordsNow`). */
interface Keep {
  readonly held: Held
  wrote: number
}

/** The panel's keeps on one world, by the system each is of. */
type Kept = Map<PanelSystem, Keep>

/** The keeps of `kept` that are an effect part's, all of them sharing the effects' one word. */
function* partsKept(kept: Kept) {
  for (const entry of kept) if ('part' in entry[0].switch) yield entry
}

/**
 * The systems' switches of one panel, and what it keeps of each world it wrote (`Keep`). `switch`
 * turns `system` on or off in `world` as the viewer asks (`asked`), at the page's priority: what the
 * panel wrote before is first given back as the page held it — its own word, its own values, or
 * none —, unless the page wrote since (its layer no longer what the panel left), whose word then
 * stands and is acted on; where the system still does not stand as asked (off by default, or held
 * off by the scene or the quality), what the page holds is kept, and its value written. `giveBack`,
 * as the panel closes, gives every world back what the page held, but where it wrote since, and
 * none to a world disposed.
 */
export function createSystemKeeps() {
  const keeps = new Map<SystemsWorld, Kept>()
  /** The parts kept on `world` whose effects' word is no longer what the panel left: the page wrote
   *  since, its word stands — each forgotten. Run before any write of the panel's. */
  const dropWrittenParts = (world: SystemsWorld, kept: Kept) => {
    for (const [system, keep] of partsKept(kept))
      if (keep.wrote !== wordsNow(system, world)) kept.delete(system)
  }
  /** The panel's write on `world` moved the effects' word: each part kept, still the panel's
   *  (`dropWrittenParts` before the write), follows it. */
  const followParts = (world: SystemsWorld, kept: Kept) => {
    for (const [system, keep] of partsKept(kept)) keep.wrote = wordsNow(system, world)
  }
  /** Gives `system` back from its keep where the page did not write since; forgets it either way. */
  const giveBack = (system: PanelSystem, world: SystemsWorld, kept: Kept) => {
    const keep = kept.get(system)
    kept.delete(system)
    if (!keep || wordsNow(system, world) !== keep.wrote) return
    restore(system, world, keep.held)
    followParts(world, kept)
  }
  const keeper = {
    /** Lets go of every world disposed: it takes no word back, and is not held till the panel
     *  closes. Run as the rows are drawn and before each switch. */
    forgetGone() {
      for (const world of keeps.keys()) if (wordsOf(world).gone()) keeps.delete(world)
    },
    /** Whether the panel holds words of `world` to give back. */
    holds: (world: SystemsWorld) => keeps.has(world),
    switch(system: PanelSystem, world: SystemsWorld, asked: boolean) {
      keeper.forgetGone()
      let kept = keeps.get(world)
      if (!kept) keeps.set(world, (kept = new Map()))
      dropWrittenParts(world, kept)
      if (kept.has(system)) {
        giveBack(system, world, kept)
        if (systemOn(system, world) === asked) {
          // Every word given back: the world is no longer held.
          if (!kept.size) keeps.delete(world)
          return
        }
      }
      const held = heldOf(system, world, kept)
      write(system, world, asked)
      kept.set(system, { held, wrote: wordsNow(system, world) })
      followParts(world, kept)
    },
    giveBack() {
      for (const [world, kept] of keeps) {
        // A world disposed takes no word back: its settings refuse it, and nothing of it is drawn.
        if (wordsOf(world).gone()) continue
        dropWrittenParts(world, kept)
        for (const system of [...kept.keys()]) giveBack(system, world, kept)
      }
      keeps.clear()
    },
  }
  return keeper
}

/** The systems' switches of one panel (`createSystemKeeps`). */
export type SystemKeeps = ReturnType<typeof createSystemKeeps>
