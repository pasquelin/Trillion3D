import { textWord } from '../../../../math/src/scalar/textHash.ts'

/**
 * THE PIPELINES A DEVICE KEEPS ACROSS THE SESSIONS IT SERVES, by what they are made of, as a
 * pipeline state cache keyed by its initializer is: a pipeline one session compiled is the one a
 * later session on the same device binds — reopened on another setting, after a failure, or a
 * second world on the device —, found made at once, never compiled again; one still compiling is
 * shared, never asked twice. What a pipeline is made of is its descriptor, its label aside, each
 * object it names read as its content: a shader module by its code, a bind group layout by its
 * entries, a pipeline layout by its groups' (`noteCreated`, where a session's handle makes them,
 * `sessionHandle.ts`), each content held by the word of its text (`textWord`), never by the text.
 * WebGPU binds a group to a pipeline whose layout is group-equivalent — the same entries —, never
 * the same object, so a session's groups bind another's pipeline.
 *
 * A descriptor that names an object made elsewhere — on the device itself, or on a device the
 * tests write — has no content key: it is built as before, never cached. A build refused is
 * dropped, and asked again by the next build. Everything is keyed by the device behind a session's
 * handle (`sharedGpuDevice`, which the callers pass), held weakly: a device lost or let go takes
 * its pipelines with it. A pipeline built for an owner — the class of a graph's program, of which
 * an editor makes one at each edit — is let go with it (`releasePipelines`); the engine's own are
 * kept for the device's life.
 *
 * Cost: a hash per object made (its descriptor serialised once) and a key per pipeline built;
 * nothing per frame.
 */
/** Each pipeline of a device by its key: its build in flight, or the pipeline it gave. */
const kept = new WeakMap<GPUDevice, Map<string, Promise<unknown>>>()
/** Each object a session made that a pipeline descriptor can name → its content's id. */
const contents = new WeakMap<object, string>()
/** The pipelines built for each owner (`cachedBuild`): where each is kept, under which key. */
const owned = new WeakMap<
  object,
  { pipelines: Map<string, Promise<unknown>>; key: string; building: Promise<unknown> }[]
>()

const pipelinesOf = (device: GPUDevice) => {
  let held = kept.get(device)
  if (!held) kept.set(device, (held = new Map()))
  return held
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

/** `made` was made by `name` of `descriptor` through a session's handle: what it is made of is
 *  noted, by its hash, a pipeline naming it keyed by it. Any other creation is not. */
export function noteCreated(name: string, descriptor: unknown, made: unknown) {
  const read = MADE[name as keyof typeof MADE] as ((d: unknown) => string | undefined) | undefined
  if (!read || typeof made !== 'object' || made === null || !descriptor) return
  const text = read(descriptor)
  if (text !== undefined) contents.set(made, `${KIND[name as keyof typeof MADE]}${textWord(text)}`)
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

/**
 * The pipeline `descriptor` describes on `device` (the device behind a session's handle): the one
 * the device made, the build in flight when one is, else `build()`, kept once it lands and dropped
 * once refused, at the call or later (the next build asks it again); kept for `owner`, where one is
 * named, until it is let go (`releasePipelines`). A descriptor that cannot be keyed is built as
 * asked.
 */
export function cachedBuild<P>(
  device: GPUDevice,
  descriptor: object,
  build: () => Promise<P>,
  owner?: object,
): Promise<P> {
  const key = pipelineKey(descriptor)
  if (key === undefined) return build()
  const pipelines = pipelinesOf(device)
  const held = pipelines.get(key)
  if (held) return held as Promise<P>
  const building: Promise<P> = build().catch((error: unknown) => {
    if (pipelines.get(key) === building) pipelines.delete(key)
    throw error
  })
  pipelines.set(key, building)
  if (owner) {
    let builds = owned.get(owner)
    if (!builds) owned.set(owner, (builds = []))
    builds.push({ pipelines, key, building })
  }
  return building
}

/** Lets go of the pipelines built for `owner` on every device (`cachedBuild`): the sessions that
 *  bind one keep theirs; asked again, it is compiled again. */
export function releasePipelines(owner: object) {
  for (const { pipelines, key, building } of owned.get(owner) ?? [])
    if (pipelines.get(key) === building) pipelines.delete(key)
  owned.delete(owner)
}
