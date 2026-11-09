import { textWord } from '../../../../math/src/scalar/textHash.ts'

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
 * of them lets it go (`releasePipelines`); one the engine asked with no owner is kept for the
 * device's life.
 *
 * Cost: a hash per object made (its descriptor serialised once) and a key per pipeline built, the
 * texts of a key found compared — the same strings at once, a copy at the cost of reading it once;
 * nothing per frame.
 */
/** A content noted (`noteCreated`): the word a key names it by, and its text. */
type Content = { readonly word: string; readonly text: string }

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

/** `made` was made by `name` of `descriptor` through a session's handle: what it is made of is
 *  noted, by its hash and its text, a pipeline naming it keyed by it. Any other creation is not. */
export function noteCreated(name: string, descriptor: unknown, made: unknown) {
  const read = MADE[name as keyof typeof MADE] as ((d: unknown) => string | undefined) | undefined
  if (!read || typeof made !== 'object' || made === null || !descriptor) return
  const text = read(descriptor)
  if (text !== undefined)
    contents.set(made, { word: `${KIND[name as keyof typeof MADE]}${textWord(text)}`, text })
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

/** Whether `entry` was built of `texts`: the key's words name each text, which one word may not. */
const builtOf = (entry: Entry, texts: readonly string[]) =>
  entry.texts.length === texts.length && entry.texts.every((text, at) => text === texts[at])

/** `entry` asked by `owner`, or by the engine where none is named: counted once an owner. */
function askedBy(entry: Entry, owner: object | undefined) {
  if (!owner) {
    entry.pinned = true
    return
  }
  let asked = owned.get(owner)
  if (!asked) owned.set(owner, (asked = new Set()))
  if (asked.has(entry)) return
  asked.add(entry)
  entry.owners++
}

/**
 * The pipeline `descriptor` describes on `device` (the device behind a session's handle): the one
 * the device made, the build in flight when one is, else `build()`, kept once it lands and dropped
 * once refused, at the call or later (the next build asks it again); kept for `owner`, where one is
 * named, until every owner that asked it let it go (`releasePipelines`), and for the device's life
 * once asked with none. A descriptor that cannot be keyed is built as asked, and so is one whose
 * key names a pipeline of other texts.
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
  const pipelines = pipelinesOf(device)
  const held = pipelines.get(key)
  if (held) {
    // Two texts of one word: the pipeline kept is another program's, never served for this one.
    if (!builtOf(held, texts)) return build()
    askedBy(held, owner)
    return held.building as Promise<P>
  }
  const building: Promise<P> = build().catch((error: unknown) => {
    if (pipelines.get(key) === entry) pipelines.delete(key)
    throw error
  })
  const entry: Entry = { pipelines, key, building, texts, owners: 0, pinned: false }
  pipelines.set(key, entry)
  askedBy(entry, owner)
  return building
}

/** `owner` lets go of the pipelines it asked on every device (`cachedBuild`): each goes, its texts
 *  with it, once no other owner holds it and the engine never asked it; the sessions that bind one
 *  keep theirs; asked again, it is compiled again. */
export function releasePipelines(owner: object) {
  for (const entry of owned.get(owner) ?? []) {
    entry.owners--
    const { pipelines, key } = entry
    if (!entry.owners && !entry.pinned && pipelines.get(key) === entry) pipelines.delete(key)
  }
  owned.delete(owner)
}
