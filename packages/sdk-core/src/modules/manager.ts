import { isTexture } from '../texture/contract.ts'
import { EngineError } from '../contracts/cache.ts'
import { renamed } from '../contracts/renamedNames.ts'
import { STRONGEST_FIRST, type RenderSettingSource } from '../runtime/renderSettings.ts'
import {
  mergeModuleParts,
  resolveModuleOption,
  type ModuleDecision,
  type ModuleDescriptor,
  type ModuleOption,
  type ModuleReason,
  type ModuleState,
} from './descriptor.ts'

/** What the manager calls on one module. Nothing of a disabled module runs. */
export interface ModuleHooks<Context, Instance> {
  /** Starts the module, when it becomes enabled, with its merged parts; returns what runs. */
  start(context: Context, parts: ModuleState['parts']): Instance
  /** Stops what `start` returned, when the module becomes disabled or the manager is disposed. */
  stop(instance: Instance): void
  /** Called on a running module whose merged parts changed at an `apply`; a module without it takes
   *  its parts at its start alone, and is stopped and started again on them. */
  update?(instance: Instance, parts: ModuleState['parts']): void
}

/** The modules of one engine: their layered options, and what runs. */
export interface ModuleManager<Name extends string, Context> {
  /** Writes what `source` says of module `name`; refused when `value` is not a module option. */
  set(source: RenderSettingSource, name: Name, value: ModuleOption): void
  /** Takes back what `source` said of module `name`. */
  clear(source: RenderSettingSource, name: Name): void
  /** What `source` said of module `name`, as written (`set`): the parts it was given held as they
   *  were, none where it said nothing — what a word written over it for a while gives back. */
  word(source: RenderSettingSource, name: Name): ModuleDecision | undefined
  /** How many times `source` wrote module `name` (`set`, `clear`), 0 before its first write: each
   *  write counts, the very word written again too — what tells a tool that wrote over that word
   *  for a while whether the source wrote since. */
  revision(source: RenderSettingSource, name: Name): number
  /** Whether module `name` is to run, why — the source or default that decided, or the module that
   *  needs it —, and its merged parts; none is to run once the manager is disposed. */
  state(name: Name): ModuleState
  /** Whether module `name` runs now: started by an `apply` and not stopped since. Read with no
   *  allocation, for a call a page makes at every frame or pointer move (`refuseModuleOff`'s
   *  `runs`). */
  runs(name: Name): boolean
  /** Stops the modules that turned off, in stop order, then starts the newly enabled ones in start
   *  order and updates the running ones whose parts changed — one that has no update hook stopped
   *  and started again on them: a change is never dropped. Returns the modules it stopped, started
   *  or updated, none where the words changed nothing. */
  apply(context: Context): readonly Name[]
  /** Stops every running module, in stop order, for good: a word written after it starts none. */
  dispose(): void
}

/** Each source's decision by module name. */
type Layers<Name extends string> = Record<RenderSettingSource, Map<Name, ModuleDecision>>

/** The refusal of a module that is not registered, `chain` the requirements that led to it. */
const missing = (chain: readonly string[]) =>
  new EngineError(
    'MODULE_MISSING',
    `Module ${chain.at(-1)} is not registered: ${chain.join(' → ')}`,
    {
      chain,
    },
  )

/** The strongest source holding a decision of module `name`, if any. */
const decidingSource = <Name extends string>(layers: Layers<Name>, name: Name) =>
  STRONGEST_FIRST.find((source) => layers[source].has(name))

/** Every enabled module of `descriptors` with its reason: those its strongest source — or, with
 *  none, its default — switches on, then, breadth-first, every module one of them requires. */
function enabledModules<Name extends string>(
  descriptors: readonly ModuleDescriptor<Name>[],
  byName: ReadonlyMap<string, ModuleDescriptor<Name>>,
  layers: Layers<Name>,
) {
  const enabled = new Map<Name, ModuleReason>()
  const queue: { name: Name; chain: string[] }[] = []
  for (const { name, enabledByDefault } of descriptors) {
    const source = decidingSource(layers, name)
    if (!(source ? layers[source].get(name) !== false : enabledByDefault)) continue
    enabled.set(name, source ?? 'default')
    queue.push({ name, chain: [name] })
  }
  for (const { name, chain } of queue)
    for (const required of byName.get(name)!.requires) {
      const path = [...chain, required]
      if (!byName.has(required)) throw missing(path)
      if (enabled.has(required as Name)) continue
      enabled.set(required as Name, { requiredBy: name })
      queue.push({ name: required as Name, chain: path })
    }
  return enabled
}

/** The enabled modules, each after those it requires, otherwise in registration order. */
function startOrder<Name extends string>(
  descriptors: readonly ModuleDescriptor<Name>[],
  byName: ReadonlyMap<string, ModuleDescriptor<Name>>,
  enabled: ReadonlyMap<Name, ModuleReason>,
) {
  const order: Name[] = [],
    seen = new Set<string>()
  const visit = (name: Name) => {
    if (seen.has(name)) return
    seen.add(name)
    for (const required of byName.get(name)!.requires) visit(required as Name)
    order.push(name)
  }
  for (const { name } of descriptors) if (enabled.has(name)) visit(name)
  return order
}

/** The number each data value is named by in a key (`partsKey`), given at its first key. */
const dataNames = new WeakMap<object, number>()
let dataNamed = 0

/** `value`, a field of data, named by its identity: its elements are never read. */
function dataName(value: object) {
  let name = dataNames.get(value)
  if (name === undefined) dataNames.set(value, (name = ++dataNamed))
  return `data ${name}`
}

/** `parts` as one string, its fields' keys sorted: two mergings of the same values read alike
 *  whatever order the sources gave their fields in. A texture (a backdrop's picture) is keyed by its
 *  identity (`Texture.id`, one a record for the session), not by what it holds: the frame follows
 *  its writes by its version. A field the module declares as data (`ModuleDescriptor.data`) — a
 *  sky light's cube given as numbers, its `texels` — is keyed by its identity too, whatever holds
 *  it, a typed array or a plain one, its elements never read: another array is a change, the same
 *  one written again none, whatever was written into it, as the module reads a cube by its array
 *  (`./sky/skyLightCubemap.ts`). Every other field is keyed by its value. A write costs the parts'
 *  settings, never the data they hold. */
function partsKey(descriptor: ModuleDescriptor, parts: ModuleState['parts']) {
  const data = descriptor.data ?? [],
    paths = new Map<unknown, string>()
  return JSON.stringify(parts, function (this: unknown, key: string, value: unknown) {
    if (!value || typeof value !== 'object') return value
    const above = paths.get(this),
      path = above ? `${above}.${key}` : key
    if (data.includes(path)) return dataName(value)
    if (isTexture(value)) return `texture ${value.id}`
    const held = Array.isArray(value)
      ? value
      : Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    paths.set(held, path)
    return held
  })
}

/** Stops the modules `names` of `running`, given in start order, through `hooks`: the last started
 *  first, each taken out of `running` before its hook runs. */
function stopModules<Name extends string, Context, Instance>(
  running: Map<Name, { instance: Instance; parts: string }>,
  hooks: Readonly<Record<Name, ModuleHooks<Context, Instance>>>,
  names: readonly Name[],
) {
  for (const name of [...names].reverse()) {
    const entry = running.get(name)!
    running.delete(name)
    hooks[name].stop(entry.instance)
  }
}

/** Module `name` made to run on `parts`, keyed `key`; whether a hook ran. Not running, it is
 *  started; running on other parts, it is told through its update hook, or, having none, stopped
 *  and started again on them — out of `running` if that stop or start throws, so it is stopped once,
 *  as `stopModules` stops, and started afresh at a later apply. Running on those parts already,
 *  nothing is done. */
function runOn<Name extends string, Context, Instance>(
  running: Map<Name, { instance: Instance; parts: string }>,
  hook: ModuleHooks<Context, Instance>,
  name: Name,
  context: Context,
  parts: ModuleState['parts'],
  key: string,
): boolean {
  const entry = running.get(name)
  if (!entry) {
    running.set(name, { instance: hook.start(context, parts), parts: key })
    return true
  }
  if (entry.parts === key) return false
  if (hook.update) hook.update(entry.instance, parts)
  else {
    try {
      hook.stop(entry.instance)
      entry.instance = hook.start(context, parts)
    } catch (error) {
      running.delete(name)
      throw error
    }
  }
  entry.parts = key
  return true
}

/**
 * What the sources wrote of the modules: each source's decision by module name (`layers`), the
 * modules written since the last apply (`written`: a module's parts are its own layers' alone, so
 * one running that none wrote holds the parts it had, never merged nor keyed again), and each
 * source's count of writes by module name (`revisions`). `write` records one, none taking the
 * source's word back.
 */
function sourceWrites<Name extends string>() {
  const layers = Object.fromEntries(
    STRONGEST_FIRST.map((source) => [source, new Map<Name, ModuleDecision>()]),
  ) as Layers<Name>
  const written = new Set<Name>()
  const revisions = Object.fromEntries(
    STRONGEST_FIRST.map((source) => [source, new Map<Name, number>()]),
  ) as Record<RenderSettingSource, Map<Name, number>>
  const write = (source: RenderSettingSource, name: Name, decision: ModuleDecision | undefined) => {
    if (decision === undefined) layers[source].delete(name)
    else layers[source].set(name, decision)
    written.add(name)
    const counts = revisions[source]
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return { layers, written, revisions, write }
}

/**
 * The manager of `descriptors`, started and stopped through `hooks` by module name. A module's value
 * is the one the strongest source holding it gives (`STRONGEST_FIRST`), its descriptor's default
 * when none does; every module an enabled one requires is enabled too, transitively, even one a
 * source switched off. A module starts after those it requires, otherwise in registration order;
 * stops are the exact reverse of the starts. This is the manager, at the root of `modules/`; each
 * module lives in its own folder under `modules/`.
 */
export function createModuleManager<Name extends string, Context, Instance>(
  descriptors: readonly ModuleDescriptor<Name>[],
  hooks: Readonly<Record<Name, ModuleHooks<Context, Instance>>>,
): ModuleManager<Name, Context> {
  const byName = new Map<string, ModuleDescriptor<Name>>(descriptors.map((d) => [d.name, d]))
  const { layers, written, revisions, write } = sourceWrites<Name>()
  // In start order: a Map keeps its insertion order.
  const running = new Map<Name, { instance: Instance; parts: string }>()
  let disposed = false
  const descriptorOf = (name: Name) => byName.get(name) ?? (missing([name]) as never)
  const partsOf = (name: Name) =>
    mergeModuleParts(
      descriptorOf(name),
      STRONGEST_FIRST.flatMap((source) => layers[source].get(name) || []),
    )
  // A module named as it was before it was renamed (a page's word, an editor's project) is read
  // under its new name.
  const current = (name: Name) => renamed('module', name)
  const manager: ModuleManager<Name, Context> = {
    set(source, given, value) {
      const name = current(given)
      write(source, name, resolveModuleOption(descriptorOf(name), value))
    },
    clear: (source, name) => manager.set(source, name, null),
    word: (source, name) => layers[source].get(current(name)),
    revision: (source, name) => revisions[source].get(current(name)) ?? 0,
    runs: (name) => running.has(current(name)),
    state(given) {
      const name = current(given)
      descriptorOf(name)
      const by = disposed ? undefined : enabledModules(descriptors, byName, layers).get(name)
      const decided = decidingSource(layers, name) ?? 'default'
      return { enabled: by !== undefined, by: by ?? decided, parts: partsOf(name) }
    },
    apply(context) {
      if (disposed) return []
      const enabled = enabledModules(descriptors, byName, layers)
      const ran = [...running.keys()].filter((name) => !enabled.has(name))
      stopModules(running, hooks, ran)
      for (const name of startOrder(descriptors, byName, enabled)) {
        if (running.has(name) && !written.has(name)) continue
        const parts = partsOf(name),
          key = partsKey(descriptorOf(name), parts)
        if (runOn(running, hooks[name], name, context, parts, key)) ran.push(name)
        // Told: a hook that threw leaves it written, told again at the next apply.
        written.delete(name)
      }
      return ran
    },
    dispose() {
      disposed = true
      stopModules(running, hooks, [...running.keys()])
    },
  }
  return manager
}
