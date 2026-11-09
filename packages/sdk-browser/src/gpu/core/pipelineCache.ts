/**
 * THE PIPELINES A DEVICE KEEPS ACROSS THE SESSIONS IT SERVES, by what they are made of, as a
 * pipeline state cache keyed by its initializer is: a pipeline one session compiled is the one a
 * later session on the same device binds — reopened on another setting, after a failure, or a
 * second world on the device —, found made at once, never compiled again; one still compiling is
 * shared, never asked twice. What a pipeline is made of is its descriptor, its label aside, each
 * object it names read as its content: a shader module by its code, a bind group layout by its
 * entries, a pipeline layout by its groups' (`noteCreated`, where a session's handle makes them,
 * `sessionHandle.ts`). WebGPU binds a group to a pipeline whose layout is group-equivalent — the
 * same entries —, never the same object, so a session's groups bind another's pipeline.
 *
 * A descriptor that names an object made elsewhere — on the device itself, or on a device the
 * tests write — has no content key: it is built as before, never cached. A build refused is
 * dropped, and asked again by the next build. Everything is keyed by the device behind a session's
 * handle (`sharedGpuDevice`, which the callers pass), held weakly: a device lost or let go takes
 * its pipelines with it.
 *
 * Cost: a key per object made (its descriptor serialised once, the code interned once per device)
 * and per pipeline built; nothing per frame.
 */
/** A pipeline of a device by its key: made, or still being built. */
type Entry = { made?: unknown; building?: Promise<unknown> }
/** What one device keeps: each content its id (`id`), each pipeline by its key. */
type Kept = { ids: Map<string, number>; pipelines: Map<string, Entry> }

const kept = new WeakMap<GPUDevice, Kept>()
/** Each object a session made that a pipeline descriptor can name → its content's id. */
const contents = new WeakMap<object, string>()

const keptOf = (device: GPUDevice) => {
  let held = kept.get(device)
  if (!held) kept.set(device, (held = { ids: new Map(), pipelines: new Map() }))
  return held
}

/** The short id of `text` on `device`, the same for the same text: a key stays short. */
function id(held: Kept, kind: string, text: string) {
  let at = held.ids.get(text)
  if (at === undefined) held.ids.set(text, (at = held.ids.size))
  return `${kind}${at}`
}

/** The text a layout's groups make: each group's id, none for a group made elsewhere. */
function groupsText(groups: Iterable<GPUBindGroupLayout | null | undefined>) {
  const named: string[] = []
  for (const group of groups) {
    const at = group ? contents.get(group) : 'null'
    if (at === undefined) return undefined
    named.push(at)
  }
  return named.join(',')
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

/** `made` was made by `name` of `descriptor` on `device`, the device behind a session's handle:
 *  what it is made of is noted, a pipeline naming it keyed by it. Any other creation is not. */
export function noteCreated(device: GPUDevice, name: string, descriptor: unknown, made: unknown) {
  const read = MADE[name as keyof typeof MADE] as ((d: unknown) => string | undefined) | undefined
  if (!read || typeof made !== 'object' || made === null || !descriptor) return
  const text = read(descriptor)
  if (text !== undefined)
    contents.set(made, id(keptOf(device), KIND[name as keyof typeof MADE], text))
}

type Stage = { module: object } | undefined
/** The key of a pipeline `descriptor`: its fields, its label aside, its layout and modules by their
 *  content; none when one of them was made where nothing noted it. */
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
  return JSON.stringify(descriptor, (field: string, value: unknown) =>
    field === 'label'
      ? undefined
      : (field === 'layout' || field === 'module') && typeof value === 'object' && value
        ? contents.get(value)
        : value,
  )
}

/** The entry of `descriptor` on `device`'s cache, made empty where it has none; none for a
 *  descriptor that cannot be keyed. */
function entryOf(device: GPUDevice, descriptor: object) {
  const key = pipelineKey(descriptor)
  if (key === undefined) return undefined
  const { pipelines } = keptOf(device)
  let entry = pipelines.get(key)
  if (!entry) pipelines.set(key, (entry = {}))
  return { entry, drop: () => pipelines.get(key) === entry && pipelines.delete(key) }
}

/**
 * The pipeline `descriptor` describes on `device` (the device behind a session's handle): the one
 * the device made, the build in flight when one is, else `build()`, kept once it lands and dropped
 * once refused, at the call or later (the next build asks it again). A descriptor that cannot be
 * keyed is built as asked.
 */
export function cachedBuild<P>(device: GPUDevice, descriptor: object, build: () => Promise<P>) {
  const found = entryOf(device, descriptor)
  if (!found) return build()
  const { entry, drop } = found
  if (entry.made !== undefined) return Promise.resolve(entry.made as P)
  if (entry.building) return entry.building as Promise<P>
  let started: Promise<P>
  try {
    started = build()
  } catch (error) {
    drop()
    throw error
  }
  const building = started.then(
    (made) => ((entry.made = made), (entry.building = undefined), made),
    (error: unknown) => {
      drop()
      throw error
    },
  )
  entry.building = building
  return building
}
