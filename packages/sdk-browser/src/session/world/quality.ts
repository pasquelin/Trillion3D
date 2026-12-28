import {
  QUALITY_GROUPS,
  type QualityGroup,
} from '../../../../sdk-core/src/runtime/renderSettings.ts'
import {
  QUALITY_LEVELS,
  QUALITY_PRESETS,
  RESOLUTION_MODES,
  type QualityLevel,
  type QualityLevels,
  type QualityPreset,
  type ResolutionMode,
} from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import {
  AUTO_RESOLUTION,
  RESOLUTION_MODE_NAMES,
  STANDARD_RESOLUTION,
} from '../../../../sdk-core/src/runtime/qualityNames.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { RenderScale } from '../../frame/scale/renderScaleOption.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { RULE_FIELDS, type WorldSettings } from './settings.ts'
import {
  familyOfSetting,
  type FamilyName,
} from '../../../../sdk-core/src/runtime/settingFamilies.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { QualityBenchmark } from '../../modules/benchmark/engine.ts'
import { log } from '../../diagnostic/events/log.ts'
import { NO_BENCHMARK, qualityHardware } from './qualityHardware.ts'

/** The resolution a world draws at: a mode, or a `scale` of the display per axis that replaces
 *  the mode's, fixed or `dynamic` — the frame budget then picks the scale between half of it and
 *  it, a third of the display at least (`MIN_RENDER_SCALE`): the native mode dynamic reaches the
 *  display's own size. */
export interface QualityResolution {
  /** `'native'`, `'sharp'`, `'mixed'`, `'fast'` or `'turbo'`: 1, 1/1.5, 1/1.7, 1/2 or 1/3 of
   *  the display per axis, each drawn at its own. */
  mode: ResolutionMode
  /** A fraction of the display per axis, in place of the mode's, a third at least. */
  scale?: number
  /** Whether the frame budget picks the scale by what each frame costs. @defaultValue false */
  dynamic?: boolean
  /** The engine's own resolution, `{ mode: 'native', standard: true }` (`STANDARD_RESOLUTION`): the
   *  display's default fraction, held while it shows 30 images a second, the render scale a page
   *  leaves unset; `dynamic`, the frame
   *  budget's choice up to that fraction (`AUTO_RESOLUTION`, the render scale `'auto'`). `mode` and
   *  `scale` are then not read. Read where the page asked no scale or `'auto'`, and not enumerable
   *  there, so a copy that changes a field (`{ ...resolution, mode: 'fast' }`) asks that field. */
  standard?: true
}

/** The quality a page asks when it creates a world (`WorldOptions.quality`). */
export interface WorldQualityOptions {
  /** Every group at the level of this name, or `'auto'`: each group at the level the hardware
   *  benchmark kept for this machine's adapter gives it; the resolution stays the page's, or the
   *  display's default. Where none is kept for the adapter, `'auto'` opens the world at once with
   *  every group at `balanced`, runs the benchmark once its first image is shown — 3 s at most —
   *  and keeps it, its levels then drawn as any quality change is, the image never held for it —
   *  unless the benchmark module is off (`world.modules.set('benchmark', false)`): it then runs
   *  none, and every group stays at `max`; a run the page asks is `world.quality.benchmark()`.
   *  @defaultValue "auto" */
  preset?: QualityPreset | 'auto'
  /** Groups the page sets over the preset: each to a level of its own, which no preset changes, or
   *  to bounds, `{ min, max }` (either left out, not both), within which it draws the preset's
   *  level — the benchmark's under `'auto'` — as it changes, the levels in the presets' order,
   *  `smooth` the coarsest (`world.quality.set`). */
  groups?: Partial<
    Record<
      QualityGroup,
      | QualityLevel
      | { min: QualityLevel; max?: QualityLevel }
      | { min?: QualityLevel; max: QualityLevel }
    >
  >
  /** The resolution; `WorldOptions.renderScale`, when given, wins. The engine's own by default:
   *  the display's default fraction, held while it shows 30 images a second (`renderScaleBounds`).
   *  @defaultValue {"mode": "native", "standard": true} */
  resolution?: QualityResolution
}

/** The render scale `resolution` asks, through the one render-scale path: none for the engine's own
 *  (`standard`), the frame budget's `'auto'` for it made dynamic (`AUTO_RESOLUTION`); else the
 *  mode's or the page's scale, fixed, or dynamic from half of it to it. */
export function renderScaleOf(resolution: QualityResolution): RenderScale | undefined {
  const { mode, scale, dynamic = false } = resolution
  if (resolution.standard) return dynamic ? 'auto' : undefined
  if (!RESOLUTION_MODE_NAMES.includes(mode))
    throw new Error(`QUALITY_RESOLUTION: no mode ${String(mode)}`)
  const max = scale ?? RESOLUTION_MODES[mode]
  return dynamic ? { min: max / 2, max } : max
}

/** `resolution` read as the engine's own, its `standard` not enumerable (`QualityResolution`). */
const standardOf = (resolution: QualityResolution) =>
  Object.defineProperty(resolution, 'standard', { value: true })

/** The resolution a render scale asks: the engine's own where the page asked none, made dynamic for
 *  `'auto'`, else its maximum, named by its mode when one has it. */
function resolutionOf(asked: RenderScale | undefined): QualityResolution {
  if (asked === undefined || Number.isNaN(asked))
    return standardOf({ mode: STANDARD_RESOLUTION.mode })
  if (asked === 'auto') return standardOf({ mode: AUTO_RESOLUTION.mode, dynamic: true })
  const dynamic = typeof asked === 'object',
    max = dynamic ? (asked.max ?? 1) : asked,
    mode = RESOLUTION_MODE_NAMES.find((name) => RESOLUTION_MODES[name] === max)
  return mode ? { mode, dynamic } : { mode: 'native', scale: max, dynamic }
}

/** What `world.quality` writes through: the render scale the page asks and the last frame's size. */
type QualityScale = {
  asked(): RenderScale | undefined
  ask(next: RenderScale | undefined): void
  drawn(): Pick<FrameMetrics, 'renderWidth' | 'renderHeight'> | null
}

const checked = <T extends string>(value: T, among: readonly string[], what: string) => {
  if (!among.includes(value)) throw new Error(`QUALITY_${what}: no ${what.toLowerCase()} ${value}`)
  return value
}

/** The bounds a page gives a group's level (`WorldQualityOptions.groups`, `set`): `min`, `max` or
 *  both. */
type Bounds = { min: QualityLevel; max?: QualityLevel } | { min?: QualityLevel; max: QualityLevel }

/** Whether `level`, what a page asks of a group, comes as bounds: an object, never `null` — those
 *  of another shape than `{ min, max }` refused (`checkBounds`). */
const isBounds = (level: QualityLevel | 'preset' | Bounds): level is Bounds =>
  typeof level === 'object' && level !== null

/** A level's place in the presets' order (`QUALITY_PRESETS`), the coarsest first. */
const rank = (level: QualityLevel) => QUALITY_PRESETS.indexOf(level)

/** `bounds` as a group keeps and gives them: a copy of the ends the page gave, nothing else, so
 *  neither the page's object nor the one `asked` gives moves the group as it changes. */
const boundsOf = (bounds: Bounds): Bounds =>
  bounds.min === undefined
    ? { max: bounds.max }
    : { min: bounds.min, ...(bounds.max && { max: bounds.max }) }

/** `level` brought within `bounds` in the presets' order: their `min` where it is coarser, their
 *  `max` where it is finer; itself without bounds. Allocates nothing: the particles read a group's
 *  level at every frame (`ParticlePool.effects`). */
function within(level: QualityLevel, bounds: Bounds | undefined): QualityLevel {
  if (!bounds) return level
  const least = bounds.min ? rank(bounds.min) : 0
  const most = bounds.max ? rank(bounds.max) : QUALITY_PRESETS.length - 1
  return QUALITY_PRESETS[clamp(rank(level), least, most)]
}

/** `preset` as a world takes it: a preset's name or `'auto'`, any other refused by name
 *  (`QUALITY_PRESET`). */
const presetOf = (preset: QualityPreset | 'auto') =>
  checked(preset, [...QUALITY_PRESETS, 'auto'], 'PRESET')

/** `asked` named by its keys alone, in their order: `{min,step}`, a list's in brackets (`[0]`); no
 *  value of it is read. */
const keysOf = (asked: object) => {
  const keys = Object.keys(asked).join(',')
  return Array.isArray(asked) ? `[${keys}]` : `{${keys}}`
}

/** `bounds` as a group takes them: an object, never a list, that holds `min`, `max` or both and
 *  nothing else, each a level, `min` not finer than `max`; any other refused as an unknown level
 *  is (`QUALITY_LEVEL`), named as written: another shape by its keys (`keysOf`), an end that is no
 *  level by its value, ends out of order by both. Bounds of neither end (`{}`) are no bounds:
 *  `'preset'` alone gives a group back unbounded. */
function checkBounds(bounds: Bounds) {
  const { min, max } = bounds
  const shapeless =
    Array.isArray(bounds) ||
    (min === undefined && max === undefined) ||
    Object.keys(bounds).some((key) => key !== 'min' && key !== 'max')
  if (shapeless) throw new Error(`QUALITY_LEVEL: no level ${keysOf(bounds)}`)
  for (const end of [min, max]) if (end !== undefined) checked(end, QUALITY_PRESETS, 'LEVEL')
  if (min && max && rank(min) > rank(max))
    throw new Error(`QUALITY_LEVEL: no level from ${min} to ${max}`)
}

/** `level` of `group` as a world takes it, bounds (`checkBounds`), or `'preset'`, which gives the
 *  group back: an unknown group or level refused by name (`QUALITY_GROUP`, `QUALITY_LEVEL`). */
function checkGroup(group: QualityGroup, level: QualityLevel | 'preset' | Bounds) {
  checked(group, QUALITY_GROUPS, 'GROUP')
  if (isBounds(level)) checkBounds(level)
  else if (level !== 'preset') checked(level, QUALITY_PRESETS, 'LEVEL')
}

/** The quality a page gives `createWorld` (`WorldQualityOptions`), checked as its setters check
 *  it — its preset, each group and its level or bounds — before anything of the world is made
 *  (`openWorld`): a world it refuses asks no device and runs no benchmark. */
export function checkQualityOptions({ preset = 'auto', groups = {} }: WorldQualityOptions = {}) {
  presetOf(preset)
  for (const [group, level] of Object.entries(groups)) checkGroup(group as QualityGroup, level)
}

/** The settings each group's levels write over `settings` — its own, the editor's left out, and,
 *  a setting declared by rule, only those a level of the group's table lists: no level writes the
 *  others, so a group set or given back never overwrites or clears what the page set of them — and
 *  the writer of a level into a source. */
function qualityWriter(settings: WorldSettings, levels: QualityLevels) {
  const { table } = settings,
    names = Object.keys(table) as (keyof typeof table)[]
  const groupNames = new Map(
    QUALITY_GROUPS.map((group) => {
      const listed = new Set(Object.values(levels[group]).flatMap((values) => Object.keys(values)))
      const own = (name: keyof typeof table) =>
        table[name].group === group &&
        !table[name].editorOnly &&
        (!RULE_FIELDS.has(name) || listed.has(name))
      return [group, names.filter(own)] as const
    }),
  )
  /** The level each group's `quality` layer holds, the last written there. */
  const held = new Map<QualityGroup, QualityLevel>()
  return {
    /** What `level` of `group` writes into `source`: its values, the defaults where it has none —
     *  a preset leaves those to the defaults, a page writes them over the preset. */
    write(group: QualityGroup, level: QualityLevel, source: 'quality' | 'page') {
      const values = levels[group][level]
      for (const name of groupNames.get(group)!) {
        const value = values[name]
        if (source === 'quality' && value === undefined) settings.clear(name, source)
        else settings.set(name, (value ?? table[name].default) as never, source)
      }
      if (source === 'quality') held.set(group, level)
    },
    /** Whether `group`'s `quality` layer holds `level`. */
    holds: (group: QualityGroup, level: QualityLevel) => held.get(group) === level,
    /** Gives `group`'s settings back from the page. */
    release(group: QualityGroup) {
      for (const name of groupNames.get(group)!) settings.clear(name, 'page')
    },
    /** Every setting `level` of `group` writes, with its value. */
    full: (group: QualityGroup, level: QualityLevel) =>
      Object.fromEntries(
        groupNames
          .get(group)!
          .map((name) => [name, levels[group][level][name] ?? table[name].default]),
      ),
  }
}
type QualityWriter = ReturnType<typeof qualityWriter>

/** The resolution through the render scale, the size last drawn and the table of the levels. */
function viewAccessors(scale: QualityScale, writer: QualityWriter) {
  return {
    /** The resolution the page asks (`QualityResolution`), through the render scale: a scale
     *  without a mode of its own reads as the native mode's with that `scale`. */
    get resolution(): QualityResolution {
      return resolutionOf(scale.asked())
    },
    set resolution(next: QualityResolution) {
      scale.ask(renderScaleOf(next))
    },
    /** The size in pixels the last image was drawn at (`FrameMetrics.renderWidth`,
     *  `renderHeight`), before it was rebuilt to the display; `null` before one. */
    get renderSize(): { width: number; height: number } | null {
      const drawn = scale.drawn()
      return drawn?.renderWidth && drawn.renderHeight
        ? { width: drawn.renderWidth, height: drawn.renderHeight }
        : null
    },
    /** The presets, each group's levels with the value of every setting they write, the family
     *  each of those settings belongs to (`familyOfSetting`: the one `world.<family>` and the
     *  schema's families name it under), and the resolution modes with their scale. */
    levels() {
      const groups = QUALITY_GROUPS.map((group) => [
        group,
        Object.fromEntries(QUALITY_PRESETS.map((level) => [level, writer.full(group, level)])),
      ])
      const written = new Set(
        QUALITY_GROUPS.flatMap((group) => Object.keys(writer.full(group, 'max'))),
      )
      return {
        presets: [...QUALITY_PRESETS],
        groups: Object.fromEntries(groups) as Record<
          QualityGroup,
          Record<QualityLevel, Record<string, boolean | number>>
        >,
        families: Object.fromEntries(
          [...written].map((name) => [name, familyOfSetting(name)!]),
        ) as Record<string, FamilyName>,
        resolution: { ...RESOLUTION_MODES },
      }
    },
  }
}

/** The preset and what the page asks of each group: a level of its own (`page`), or bounds
 *  (`bounds`), a group in one of them at most. */
type QualityState = {
  preset: QualityPreset | 'auto'
  page: Map<QualityGroup, QualityLevel>
  bounds: Map<QualityGroup, Bounds>
}

/** Each group's levels: the preset's (`preset`), the one it is drawn at (`drawn`) — the page's own,
 *  else the preset's within the page's bounds —, and `settle`, which writes the latter into the
 *  `quality` layer: `always`, else only where that layer holds another, so a level that stands
 *  writes nothing. */
function groupLevels(
  state: QualityState,
  writer: QualityWriter,
  preset: (group: QualityGroup) => QualityLevel,
) {
  const bounded = (group: QualityGroup) => within(preset(group), state.bounds.get(group))
  return {
    preset,
    drawn: (group: QualityGroup) => state.page.get(group) ?? bounded(group),
    settle(group: QualityGroup, always = false) {
      const level = bounded(group)
      if (always || !writer.holds(group, level)) writer.write(group, level, 'quality')
    },
  }
}
type GroupLevels = ReturnType<typeof groupLevels>

/** The preset and each group's level drawn: `state` the preset, `groups` each group's levels,
 *  `writePreset` writes the preset through. */
function presetAccessors(state: QualityState, groups: GroupLevels, writePreset: () => void) {
  return {
    /** The preset every group follows, `'custom'` once a group the page set or bounded is drawn at
     *  another level. Written, the groups the page has not set take the preset's level, within
     *  their bounds. */
    get preset(): QualityPreset | 'auto' | 'custom' {
      for (const group of QUALITY_GROUPS)
        if (groups.drawn(group) !== groups.preset(group)) return 'custom'
      return state.preset
    },
    set preset(next: QualityPreset | 'auto') {
      state.preset = presetOf(next)
      writePreset()
    },
    /** The level `group` is drawn at: the page's, else the preset's within the page's bounds. */
    get: (group: QualityGroup): QualityLevel =>
      groups.drawn(checked(group, QUALITY_GROUPS, 'GROUP')),
  }
}

/** What the page asks of each group, read and set: `state` what it asks, `writer` the writer of
 *  the levels, `groups` each group's levels, `written` told once a group is set. */
function groupAccessors(
  state: QualityState,
  writer: QualityWriter,
  groups: GroupLevels,
  written: () => void,
) {
  /** `group` given to the preset, within `level` where it is bounds: its level written into the
   *  `quality` layer where it moves, then the page's values of its settings released where it was
   *  `forced` or `level` is `'preset'`. */
  const follow = (group: QualityGroup, level: Bounds | 'preset', forced: boolean) => {
    if (level !== 'preset') state.bounds.set(group, boundsOf(level))
    groups.settle(group)
    if (forced || level === 'preset') writer.release(group)
  }
  return {
    /** What the page asks of `group`, as `set` takes it: a level of its own, a copy of its bounds,
     *  else `'preset'`. */
    asked(
      group: QualityGroup,
    ):
      | QualityLevel
      | 'preset'
      | { min: QualityLevel; max?: QualityLevel }
      | { min?: QualityLevel; max: QualityLevel } {
      const bounds = state.bounds.get(checked(group, QUALITY_GROUPS, 'GROUP'))
      return state.page.get(group) ?? (bounds ? boundsOf(bounds) : 'preset')
    },
    /** Sets what the page asks of `group`: a level, which the group keeps whatever the preset;
     *  bounds, `{ min, max }` (either left out, not both), within which the group follows the
     *  preset's level as it changes; or `'preset'`, which gives the group back to the preset,
     *  unbounded. A level replaces the values the page gave by hand to the group's settings;
     *  `'preset'`, and bounds given to a group that held a level, clear them.
     *  `set(group, asked(group))` leaves a bounded group as it is, and replaces or clears those
     *  values of any other. */
    set(
      group: QualityGroup,
      level:
        | QualityLevel
        | 'preset'
        | { min: QualityLevel; max?: QualityLevel }
        | { min?: QualityLevel; max: QualityLevel },
    ) {
      checkGroup(group, level)
      const forced = state.page.delete(group)
      state.bounds.delete(group)
      if (level === 'preset' || isBounds(level)) follow(group, level, forced)
      else {
        state.page.set(group, level)
        writer.write(group, level, 'page')
      }
      written()
    },
  }
}

/** What is said where the benchmark's level switches the shadows off. */
const SHADOWS_OFF =
  "quality: the hardware benchmark found a slow machine, so no light casts a shadow under 'auto'. Give the shadows a level (world.quality.set('shadows', 'balanced')) or measure again (world.quality.benchmark())."

/** Says, with the `indices` it was read from, that the level found switches the shadows off, each time
 *  it starts to: the page never asked it, and an image alone does not tell it from a fault. `found`
 *  says whether that level leaves none while the shadows module runs. What the page asks is its own:
 *  a value or a level (its `page` layer), a preset it names, a bound that leaves none. The function
 *  returned looks again, called as any of them moves: a write of the setting calls it itself. */
function shadowsOffTold(settings: WorldSettings, found: () => boolean, indices: () => unknown) {
  let off = false
  const look = () => {
    const was = off
    off =
      settings.get('shadowQuality') === 0 &&
      settings.source('shadowQuality') === 'quality' &&
      found()
    if (off && !was) log.warn(SHADOWS_OFF, indices())
  }
  settings.watch('shadowQuality', look)
  settings.watchSource('shadowQuality', look)
  return look
}

/**
 * `world.quality`: the presets and levels over the world's settings registry, and the resolution
 * over its render scale. A preset writes the registry's `quality` layer, a group the page sets its
 * `page` layer, which no preset overwrites; a group the page bounds takes the preset's level within
 * its bounds, written into the `quality` layer once it moves. `scale` reads and writes the render
 * scale the page asks, and gives the last frame's metrics, which hold the size it was drawn at.
 * Under `'auto'` the groups take the levels of the hardware benchmark's result
 * (`qualityHardware.ts`); the resolution stays the page's or the display's default; with none
 * kept, one run is made once the first image is shown, the groups at a safe level until it lands.
 * `shadowsRun` says whether the world's shadows module runs: off, levels without shadows are not said.
 */
export function createWorldQuality(
  settings: WorldSettings,
  scale: QualityScale,
  options: WorldQualityOptions = {},
  levels: QualityLevels = QUALITY_LEVELS,
  benchmark: QualityBenchmark = NO_BENCHMARK,
  shadowsRun: () => boolean = () => true,
) {
  const writer = qualityWriter(settings, levels)
  // Checked as the world was made (`checkQualityOptions`).
  const state: QualityState = {
    preset: options.preset ?? 'auto',
    page: new Map(),
    bounds: new Map(),
  }
  const auto = () => state.preset === 'auto'
  const hardware = qualityHardware(benchmark, () => auto() && writePreset())
  const levelOf = (group: QualityGroup): QualityLevel =>
    auto() ? hardware.level(group) : (state.preset as QualityLevel)
  const groups = groupLevels(state, writer, levelOf)
  /** Writes the preset's level of every group — a bounded group's within its bounds, once it
   *  moves —, looking for the hardware's levels the first time under `'auto'`. */
  const writePreset = () => {
    for (const group of QUALITY_GROUPS) groups.settle(group, !state.bounds.has(group))
    shadowsTurned()
    if (auto()) hardware.look()
  }
  const shadowless = (level: QualityLevel) => writer.full('shadows', level).shadowQuality === 0
  const shadowsTurned = shadowsOffTold(
    settings,
    () => {
      const max = state.bounds.get('shadows')?.max
      if (!auto() || !shadowsRun() || (max && shadowless(max))) return false
      return shadowless(levelOf('shadows'))
    },
    hardware.indices,
  )
  const chosen = () => {
    state.preset = 'auto'
    writePreset()
  }
  const quality = joined(
    presetAccessors(state, groups, writePreset),
    groupAccessors(state, writer, groups, shadowsTurned),
    viewAccessors(scale, writer),
    hardware.accessors(chosen),
  )
  writePreset()
  for (const [group, level] of Object.entries(options.groups ?? {}))
    quality.set(group as QualityGroup, level)
  /** `decided` is settled once the levels of the first image are written: under `'auto'`, the kept
   *  benchmark result read, else the run asked — measuring once the first image is shown — and
   *  the safe level written —, never its answer, which is drawn once it lands; at once under a
   *  named preset. The world opens its first session after it. `shadowsTurned` is told each turn
   *  of the shadows module. */
  return { quality, decided: hardware.settled, shadowsTurned }
}
