import { textWord } from '../../../../math/src/scalar/textHash.ts'
import { GRAPH_VALUES_DECL } from '../../materials/graph/valuesStruct.ts'
import { holdIdle } from '../../frame/scheduling.ts'
import { askedLast } from '../../../../math/src/sequence/askedLast.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

/**
 * THE PIPELINES A DEVICE KEEPS ACROSS THE SESSIONS IT SERVES, by what they are made of, as a
 * pipeline state cache keyed by its initializer is: a pipeline one session compiled is the one a
 * later session on the same device binds — reopened on another setting, after a failure, or a
 * second world on the device —, found made at once, never compiled again; one still compiling is
 * shared, never asked twice. What a pipeline is made of is its descriptor, its label aside, each
 * object it names read as its content: a shader module by its code, a bind group layout by its
 * entries, a pipeline layout by its groups' (`noteCreated`, where a session's handle makes them,
 * `sessionHandle.ts`). A key names each content by the word of its text (`textWord`), short; the
 * texts themselves are held by the objects that are made of them and by the pipelines kept, and a
 * key found is a pipeline served only where every text it was built of is the one asked: two texts
 * of one word are never one pipeline — the second is built as asked, and kept by none. WebGPU binds
 * a group to a pipeline whose layout is group-equivalent — the same entries —, never the same
 * object, so a session's groups bind another's pipeline.
 *
 * A descriptor that names an object made elsewhere — on the device itself, or on a device the
 * tests write — has no content key: it is built as before, never cached. A build refused is
 * dropped, and asked again by the next build. Everything is keyed by the device behind a session's
 * handle (`sharedGpuDevice`, which the callers pass), held weakly: a device lost or let go takes
 * its pipelines with it. A pipeline built for owners — the class of a graph's program, of which an
 * editor makes one at each edit, a decal's program — is let go, its texts with it, once the last
 * of them lets it go (`releasePipelines`); so is one made of a module that holds a material's
 * program — the transparent pass's, a shadow map's raster of the cutouts, a trace of the masks —,
 * whoever asked it, once every module of the kind it is made of is collected (`followerOf`): an edit,
 * or the session's next set of programs, makes another module, the old one's pipelines then going
 * with it — kept a while for the next ask, a world opened again or a setting switched back finding
 * them made: the oldest go first past `LINGERING`, and all once none was let go for `LINGER_MS`.
 * One the engine asked with no owner, of its own texts alone, is kept for the device's life. The
 * modules that hold a material's program are counted on their device while they live
 * (`programModulesLive`): what an edit's proof reads, the count flat over edits once the collector
 * ran where every table that compiles a program lets an edit's go with it.
 *
 * Cost: a hash per object made (its descriptor serialised once) and a key per pipeline built, the
 * texts of a key found compared — the same strings at once, a copy at the cost of reading it once;
 * nothing per frame.
 */
/** A content noted (`noteCreated`): the word a key names it by, its text, and whether it is a
 *  module that holds a material's program (`GRAPH_VALUES_DECL`). */
type Content = { readonly word: string; readonly text: string; readonly program: boolean }

/** A pipeline a device keeps, under its key in `pipelines`. */
type Entry = {
  readonly pipelines: Map<string, Entry>
  readonly key: string
  /** Its build in flight, or the pipeline it gave. */
  readonly building: Promise<unknown>
  /** The texts of the objects its descriptor names, in the order of its key. */
  readonly texts: readonly string[]
  /** The owners that asked it and have not let it go. */
  owners: number
  /** Asked with no owner: the engine's, never let go. */
  pinned: boolean
}

/** Each pipeline of a device by its key. */
const kept = new WeakMap<GPUDevice, Map<string, Entry>>()
/** Each object a session made that a pipeline descriptor can name → its content. */
const contents = new WeakMap<object, Content>()
/** The pipelines each owner asked (`cachedBuild`), each once. */
const owned = new WeakMap<object, Set<Entry>>()
/** The owner of the pipelines kept while each object lives (`ownerUntilCollected`). */
const untilCollected = new WeakMap<object, object>()
/** An object collected lets go of the pipelines asked for it, each kept a while (`lingering`). */
const collected = new FinalizationRegistry<object>((owner) => lingerPipelines(owner))
/** How many pipelines a device keeps that no module holds any more (`lingering`).
 *  @internal */
export const LINGERING = 256
/** How long those are kept once none was let go: an edit after another, a world opened again or a
 *  setting switched back finds them; a page at rest holds none. */
export const LINGER_MS = 10_000
/** Each device's pipelines no module holds any more, the one let go longest ago first: found made
 *  by the next ask of their texts, which holds them again, until `LINGERING` others were let go
 *  since, or none was for `LINGER_MS`. A device let go takes its own with it, at the latest once
 *  that time ran out. */
const lingering = new WeakMap<
  Map<string, Entry>,
  {
    readonly entries: Map<Entry, true>
    readonly idle: ReturnType<typeof holdIdle>
    readonly drain: () => void
  }
>()

const pipelinesOf = (device: GPUDevice) => {
  let held = kept.get(device)
  if (!held) kept.set(device, (held = new Map()))
  return held
}

/** The text a layout's groups make: each group's own text, a line each, `null` for a hole; none
 *  for a group made elsewhere. A group's text is JSON, which holds no line break. */
function groupsText(groups: Iterable<GPUBindGroupLayout | null | undefined>) {
  const named: string[] = []
  for (const group of groups) {
    const text = group ? contents.get(group)?.text : 'null'
    if (text === undefined) return undefined
    named.push(text)
  }
  return named.join('\n')
}

/** The objects a pipeline descriptor names, and what each is read by. */
const MADE = {
  createShaderModule: (d: GPUShaderModuleDescriptor) => d.code,
  createBindGroupLayout: (d: GPUBindGroupLayoutDescriptor) => JSON.stringify(d.entries),
  createPipelineLayout: (d: GPUPipelineLayoutDescriptor) => groupsText(d.bindGroupLayouts),
} as const
const KIND: Record<keyof typeof MADE, string> = {
  createShaderModule: 'm',
  createBindGroupLayout: 'b',
  createPipelineLayout: 'p',
}

/** Each device's modules alive that hold a material's program (`noteCreated`), each counted down
 *  as it is collected. */
const programModules = new WeakMap<GPUDevice, { live: number }>()
const modulesCollected = new FinalizationRegistry<{ live: number }>((count) => void count.live--)
const noModules = () => ({ live: 0 })

/** `made` was made by `name` of `descriptor` on `device` through a session's handle: what it is made
 *  of is noted once, by its hash and its text, a pipeline naming it keyed by it, and a module that
 *  holds a material's program counted while it lives (`programModulesLive`). Any other creation is
 *  not. */
export function noteCreated(device: GPUDevice, name: string, descriptor: unknown, made: unknown) {
  const read = MADE[name as keyof typeof MADE] as ((d: unknown) => string | undefined) | undefined
  if (!read || typeof made !== 'object' || made === null || !descriptor || contents.has(made))
    return
  const text = read(descriptor)
  if (text === undefined) return
  const program = name === 'createShaderModule' && text.includes(GRAPH_VALUES_DECL)
  contents.set(made, { word: `${KIND[name as keyof typeof MADE]}${textWord(text)}`, text, program })
  if (!program) return
  const count = entryOf(programModules, device, noModules)
  count.live++
  modulesCollected.register(made, count)
}

type Stage = { module: object } | undefined
/** The key of a pipeline `descriptor` — its fields, its label aside, its layout and modules by the
 *  word of their content — and the texts of those, in the key's order; none when one of them was
 *  made where nothing noted it. */
function pipelineKey(descriptor: object) {
  const { layout, vertex, fragment, compute } = descriptor as {
    layout?: unknown
    vertex?: Stage
    fragment?: Stage
    compute?: Stage
  }
  if (layout !== 'auto' && !(typeof layout === 'object' && layout && contents.has(layout)))
    return undefined
  for (const stage of [vertex, fragment, compute])
    if (stage && !contents.has(stage.module)) return undefined
  const texts: string[] = []
  let noted = true
  const key = JSON.stringify(descriptor, (field: string, value: unknown) => {
    if (field === 'label') return undefined
    if ((field !== 'layout' && field !== 'module') || typeof value !== 'object' || !value)
      return value
    const content = contents.get(value)
    if (!content) return void (noted = false)
    texts.push(content.text)
    return content.word
  })
  return noted ? { key, texts } : undefined
}

/** The owner of pipelines kept while `held` lives, whoever asks them, then let go with it, each
 *  kept a while (`lingerPipelines`): a program an editor makes at each edit, a module of one. */
export function ownerUntilCollected(held: object) {
  let owner = untilCollected.get(held)
  if (!owner) {
    untilCollected.set(held, (owner = {}))
    collected.register(held, owner)
  }
  return owner
}

/** Whether `module` holds a material's program (`GRAPH_VALUES_DECL`), read as it was noted. */
const holdsProgram = (module: object) => contents.get(module)?.program === true

const NO_OWNERS: readonly object[] = []

/** What owns a pipeline asked with no owner: each of its modules that holds a material's program
 *  (`holdsProgram`), whose pipelines go with it — another module of the same text holding them
 *  too —; none, the engine's, for a pipeline of the engine's own texts. */
function ownersOfModules(descriptor: object) {
  const { vertex, fragment, compute } = descriptor as Record<string, Stage>
  let owners: object[] | undefined
  for (const stage of [vertex, fragment, compute])
    if (stage && holdsProgram(stage.module)) (owners ??= []).push(ownerUntilCollected(stage.module))
  return owners ?? NO_OWNERS
}

/** Whether `entry` was built of `texts`: the key's words name each text, which one word may not. */
const builtOf = (entry: Entry, texts: readonly string[]) =>
  entry.texts.length === texts.length && entry.texts.every((text, at) => text === texts[at])

/** `entry` asked by `owners`, or by the engine where there are none: counted once an owner, and
 *  no longer lingering. */
function askedBy(entry: Entry, owners: readonly object[]) {
  if (!entry.owners && !entry.pinned) lingering.get(entry.pipelines)?.entries.delete(entry)
  if (!owners.length) entry.pinned = true
  for (const owner of owners) {
    let asked = owned.get(owner)
    if (!asked) owned.set(owner, (asked = new Set()))
    if (asked.has(entry)) continue
    asked.add(entry)
    entry.owners++
  }
}

/**
 * The pipeline `descriptor` describes on `device` (the device behind a session's handle): the one
 * the device made, the build in flight when one is, else `build()`, kept once it lands and dropped
 * once refused, at the call or later (the next build asks it again); kept for `owner`, where one is
 * named — else for the modules of a material's program it is made of (`ownersOfModules`) —, until every
 * owner that asked it let it go (`releasePipelines`), and for the device's life once asked with
 * none. A descriptor that cannot be keyed is built as asked, and so is one whose key names a
 * pipeline of other texts.
 */
export function cachedBuild<P>(
  device: GPUDevice,
  descriptor: object,
  build: () => Promise<P>,
  owner?: object,
): Promise<P> {
  const keyed = pipelineKey(descriptor)
  if (keyed === undefined) return build()
  const { key, texts } = keyed
  const owners = owner ? [owner] : ownersOfModules(descriptor)
  const pipelines = pipelinesOf(device)
  const held = pipelines.get(key)
  if (held) {
    // Two texts of one word: the pipeline kept is another program's, never served for this one.
    if (!builtOf(held, texts)) return build()
    askedBy(held, owners)
    return held.building as Promise<P>
  }
  const building: Promise<P> = build().catch((error: unknown) => {
    if (pipelines.get(key) === entry) pipelines.delete(key)
    throw error
  })
  const entry: Entry = { pipelines, key, building, texts, owners: 0, pinned: false }
  pipelines.set(key, entry)
  askedBy(entry, owners)
  return building
}

/** `owner` holds every pipeline `device` keeps that the engine does not keep for good — a session's
 *  own, a material program's, one lingering —, as if it had asked each (`cachedBuild`): kept until
 *  it lets them go (`lingerPipelines`), whoever else lets them go meanwhile. What a preparation
 *  keeps for the world to come (`../../session/world/prepareEngine.ts`). */
export function holdKeptPipelines(device: GPUDevice, owner: object) {
  for (const entry of kept.get(device)?.values() ?? []) if (!entry.pinned) askedBy(entry, [owner])
}

/** How many pipelines `device` keeps, and how many of them an owner or the engine holds — the
 *  others lingering.
 *  @internal */
export function pipelinesKept(device: GPUDevice) {
  const pipelines = [...(kept.get(device)?.values() ?? [])]
  return {
    kept: pipelines.length,
    held: pipelines.filter((entry) => entry.owners > 0 || entry.pinned).length,
  }
}

/** How many modules that hold a material's program `device` has alive (`noteCreated`).
 *  @internal */
export const programModulesLive = (device: GPUDevice) => programModules.get(device)?.live ?? 0

/** `entry` out of its device's pipelines, its texts with it, unless it is held again. */
function drop(entry: Entry) {
  if (!entry.owners && !entry.pinned && entry.pipelines.get(entry.key) === entry)
    entry.pipelines.delete(entry.key)
}

/** The lingering pipelines of `pipelines`' device, made at the first let go. */
function lingeringOf(pipelines: Map<string, Entry>) {
  let held = lingering.get(pipelines)
  if (held) return held
  const entries = new Map<Entry, true>()
  const drain = () => {
    for (const entry of entries.keys()) drop(entry)
    entries.clear()
  }
  lingering.set(pipelines, (held = { entries, idle: holdIdle(LINGER_MS), drain }))
  return held
}

/** `entry`, which nothing holds any more, kept for the next ask: past `LINGERING`, the one let go
 *  longest ago goes, and all go once none was let go for `LINGER_MS`. One its device dropped — a
 *  refused build — is not kept. */
function lingerOn(entry: Entry) {
  if (entry.pipelines.get(entry.key) !== entry) return
  const held = lingeringOf(entry.pipelines)
  askedLast(held.entries, entry, true, LINGERING, drop)
  held.idle.restart(held.drain)
}

/** What `owner` asked that nothing holds any more once it let go, each handed to `freed`. */
function letGo(owner: object, freed: (entry: Entry) => void) {
  for (const entry of owned.get(owner) ?? []) if (!--entry.owners && !entry.pinned) freed(entry)
  owned.delete(owner)
}

/** `owner` lets go of the pipelines it asked on every device (`cachedBuild`): each goes, its texts
 *  with it, once no other owner holds it and the engine never asked it; the sessions that bind one
 *  keep theirs; asked again, it is compiled again. */
export function releasePipelines(owner: object) {
  letGo(owner, drop)
}

/** `owner` lets go of the pipelines it asked, as `releasePipelines` does, each that nothing holds
 *  any more kept a while first (`lingerOn`): an owner whose object was collected (`collected`). */
export function lingerPipelines(owner: object) {
  letGo(owner, lingerOn)
}
