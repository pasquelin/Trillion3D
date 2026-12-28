/**
 * The render settings registry: one typed table of the engine's switchable settings, each value
 * resolved from five sources by priority, `default < scene < quality < page < editor`. A source
 * never overwrites a stronger one: a loaded scene's manifest writes the `scene` layer, a preset the
 * `quality` layer, the page its own, and a value the page set holds through every preset change. The table references the engine's own constants as
 * its defaults, never a copy, so with nothing written every setting is exactly today's value.
 */

import { settingFits } from '../contracts/settingRules.ts'

/** The groups a quality level is chosen for, in their code names (the D3 names, in English). */
export const QUALITY_GROUPS = [
  'viewDistance',
  'edgeSmoothing',
  'imageEffects',
  'shadows',
  'textures',
  'effects',
  'indirectLight',
  'foliage',
] as const
/** A group a quality level is chosen for. */
export type QualityGroup = (typeof QUALITY_GROUPS)[number]

/** What every setting says beside its value: who writes it. How a change reaches the image, and
 *  what it throws away, is the hook's that applies it (`watch`), never a word of the table. */
interface EntryBase {
  /** The quality group whose levels write it. */
  group: QualityGroup
  /** Set by the editor alone: neither a preset nor a page writes it. */
  editorOnly: boolean
}

/** A switch of the table. */
export type FlagSettingEntry = EntryBase & { kind: 'flag'; default: boolean }
/** A number of the table, whole or not, within its range. */
export type NumberSettingEntry = EntryBase & {
  kind: 'int' | 'float'
  default: number
  range: readonly [number, number]
}
/** One of the table's named choices. */
export type ChoiceSettingEntry = EntryBase & {
  kind: 'choice'
  default: string
  choices: readonly string[]
}
/** A text of the table: any string. */
export type TextSettingEntry = EntryBase & { kind: 'text'; default: string }
/** One setting of the table: its kind, its default — an engine constant — and its bounds. */
export type RenderSettingEntry =
  FlagSettingEntry | NumberSettingEntry | ChoiceSettingEntry | TextSettingEntry

/** A setting's value: a switch, a number, or one of its choices. */
export type RenderSettingValue = boolean | number | string
/** The value type of `entry`. */
type ValueOf<E extends RenderSettingEntry> = E extends { kind: 'flag' }
  ? boolean
  : E extends { kind: 'choice'; choices: readonly (infer C)[] }
    ? C
    : E extends { kind: 'text' }
      ? string
      : number

/** Who wrote a value, weakest first after the default: the loaded scene's manifest, a preset, the
 *  page, the editor. */
export type RenderSettingSource = 'scene' | 'quality' | 'page' | 'editor'
/** The written sources, strongest first: the first that holds a value gives it. */
export const STRONGEST_FIRST: readonly RenderSettingSource[] = [
  'editor',
  'page',
  'quality',
  'scene',
]

/** Throws unless `value` is one `entry` takes from `source`. */
function check(name: string, entry: RenderSettingEntry, value: unknown, source: string) {
  if (entry.editorOnly && source !== 'editor')
    throw new Error(`RENDER_SETTING_EDITOR_ONLY: ${name} is the editor's`)
  if (!settingFits({ ...entry, field: name }, value))
    throw new Error(`RENDER_SETTING_VALUE: ${name} does not take ${String(value)}`)
}

/** The layers of a registry over `table` and the two reads of them: an entry by name, refused when
 *  unknown, and the value a name resolves to, the strongest layer's else the entry's default. */
function layeredValues(table: Readonly<Record<string, RenderSettingEntry>>) {
  const layers: Record<RenderSettingSource, Map<string, RenderSettingValue>> = {
    scene: new Map(),
    quality: new Map(),
    page: new Map(),
    editor: new Map(),
  }
  const entryOf = (name: string) => {
    const entry = table[name]
    if (!entry) throw new Error(`RENDER_SETTING_UNKNOWN: ${name}`)
    return entry
  }
  const resolve = (name: string): RenderSettingValue => {
    for (const source of STRONGEST_FIRST) {
      const value = layers[source].get(name)
      if (value !== undefined) return value
    }
    return entryOf(name).default
  }
  /** The strongest source holding a value of `name`, `'default'` where none does. */
  const sourceOf = (name: string): RenderSettingSource | 'default' =>
    STRONGEST_FIRST.find((source) => layers[source].has(name)) ?? 'default'
  return { layers, entryOf, resolve, sourceOf }
}

/** `hook` added to those of `name` in `hooks`; returns its remover. */
function hear<H>(hooks: Map<string, Set<H>>, name: string, hook: H) {
  const set = hooks.get(name) ?? new Set()
  hooks.set(name, set.add(hook))
  return () => void set.delete(hook)
}

/** The hooks of a registry and its write: `write(name, change)` runs `change` on a layer, then the
 *  hooks of `name` if its resolved value moved, and its `sourceHooks` if the source it resolves
 *  from did (`sourceOf`), the value the same or not. */
function hookedWrites(
  resolve: (name: string) => RenderSettingValue,
  sourceOf: (name: string) => RenderSettingSource | 'default',
) {
  const hooks = new Map<string, Set<(value: never) => void>>()
  const sourceHooks = new Map<string, Set<() => void>>()
  const write = (name: string, change: () => void) => {
    const before = resolve(name),
      source = sourceOf(name)
    change()
    const after = resolve(name)
    if (after !== before) for (const hook of hooks.get(name) ?? []) hook(after as never)
    if (sourceOf(name) !== source) for (const hook of sourceHooks.get(name) ?? []) hook()
  }
  return { hooks, sourceHooks, write }
}

/** Each source's writes by name: `count` one, `revision` how many so far, 0 before the first. */
export function writeCounts<Name extends string>() {
  const revisions = Object.fromEntries(
    STRONGEST_FIRST.map((source) => [source, new Map<Name, number>()]),
  ) as Record<RenderSettingSource, Map<Name, number>>
  return {
    count(source: RenderSettingSource, name: Name) {
      const counts = revisions[source]
      counts.set(name, (counts.get(name) ?? 0) + 1)
    },
    revision: (source: RenderSettingSource, name: Name) => revisions[source].get(name) ?? 0,
  }
}

/**
 * A registry over `table`: every value resolved from its layers by priority, and the hooks that
 * apply a setting called once each time its resolved value changes — never for a write a stronger
 * source hides.
 */
export function createRenderSettings<T extends Readonly<Record<string, RenderSettingEntry>>>(
  table: T,
) {
  type Name = keyof T & string
  const { layers, entryOf, resolve, sourceOf } = layeredValues(table)
  const { hooks, sourceHooks, write } = hookedWrites(resolve, sourceOf)
  const { count, revision } = writeCounts<string>()
  return {
    /** The table the registry resolves. */
    table,
    /** The value `name` resolves to now. */
    get: <N extends Name>(name: N) => resolve(name) as ValueOf<T[N]>,
    /** The strongest source holding a value of `name`, `'default'` when none does. */
    source(name: Name): RenderSettingSource | 'default' {
      entryOf(name)
      return sourceOf(name)
    },
    /** Whether the layer of `source` holds a value of `name`. */
    holds(name: Name, source: RenderSettingSource) {
      entryOf(name)
      return layers[source].has(name)
    },
    /** The value the layer of `source` holds of `name`, none where it holds none: what that source
     *  wrote, whatever a stronger one says. */
    heldBy<N extends Name>(name: N, source: RenderSettingSource) {
      entryOf(name)
      return layers[source].get(name) as ValueOf<T[N]> | undefined
    },
    /** How many times `source` wrote `name` (`set`, `clear`), 0 before its first write: each write
     *  counts, the very value written again too — what tells a tool that wrote over that value for
     *  a while whether the source wrote since. */
    revision(name: Name, source: RenderSettingSource) {
      entryOf(name)
      return revision(source, name)
    },
    /** Writes `value` into the layer of `source`; refused when out of the entry's bounds. */
    set<N extends Name>(name: N, value: ValueOf<T[N]>, source: RenderSettingSource) {
      check(name, entryOf(name), value, source)
      count(source, name)
      write(name, () => layers[source].set(name, value))
    },
    /** Removes the value `source` wrote for `name`: a weaker source's, or the default, shows. */
    clear(name: Name, source: RenderSettingSource) {
      entryOf(name)
      count(source, name)
      write(name, () => layers[source].delete(name))
    },
    /** Calls `hook` each time the source `name` resolves from (`source`) changes; returns its
     *  remover. */
    watchSource(name: Name, hook: () => void) {
      entryOf(name)
      return hear(sourceHooks, name, hook)
    },
    /** Calls `hook` with each new resolved value of `name`; returns its remover. */
    watch<N extends Name>(name: N, hook: (value: ValueOf<T[N]>) => void) {
      entryOf(name)
      return hear(hooks, name, hook as (value: never) => void)
    },
  }
}
