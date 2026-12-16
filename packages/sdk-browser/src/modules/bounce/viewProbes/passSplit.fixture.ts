// The compute passes an image of the view probes encodes on the kit's device
// (`viewProbesRuntime.fixture.ts`), read back from what the device recorded
// (`EncoderRecords.computePasses`): each dispatch's kernel, its key — the kernel, every
// resource its groups bind and how, its grid or the buffer and offset of its arguments — and
// the resources it reads and writes; and the worlds an image is cast in beyond its context's
// settings: a view of three closures, the world's probes with their probe cache. For the tests
// of the view probes' passes (`passSplit.test.ts`, `viewProbesView.test.ts`).
import { fnv1a } from '../../../../../math/src/scalar/textHash.ts'
import type { PassCommands } from '../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { NO_PLACEMENT_BOXES } from '../../../geometry/dag/placement/placementBoxes.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import { viewProbeSettingsOf } from '../../../lighting/bounce/screen/settingsOf.ts'
import { surfaceHitReads } from '../../../lighting/surfaceAtlas/frame.ts'
import {
  closureTilesOf,
  encodeClosureTiles,
} from '../../../visibility/closureTiles/closureTiles.ts'
import {
  encodeProbeImage,
  probesRuntime,
} from '../../../lighting/deferred/viewProbesRuntime.fixture.ts'
import { createGpuBounceProbes } from '../probes/probes.ts'
import { stepUntil, turns } from '../../../../../../tests/kit/turns.ts'

/** A dispatch of an image: its kernel's entry point, its key — the entry point and a digest of its
 *  grid or arguments and of every resource its groups bind, with how —, and the resources it reads
 *  and writes, a texture by itself whatever its view. */
interface Dispatched {
  entry: string
  key: string
  reads: Set<unknown>
  writes: Set<unknown>
}

/** A layout's entry, a group and a view as the kit's device keeps them: their descriptors. */
type LayoutEntry = {
  binding: number
  buffer?: { type?: string }
  storageTexture?: { access?: string }
  texture?: object
}
type Group = {
  layout?: { entries?: LayoutEntry[] }
  entries?: { binding: number; resource?: unknown }[]
}
type View = {
  texture?: { label?: string }
  baseMipLevel?: number
  mipLevelCount?: number
  baseArrayLayer?: number
  arrayLayerCount?: number
}
type Pipeline = { entryPoint: string; layout?: { bindGroupLayouts?: unknown[] } }

/** How a kernel reaches what its layout's entry `entry` binds: `r` read, `w` written, `rw` both;
 *  nothing for a sampler. A storage buffer is both, whatever the kernel does with it. */
function accessOf(entry: LayoutEntry | undefined) {
  if (entry?.buffer) return entry.buffer.type === 'storage' ? 'rw' : 'r'
  if (entry?.storageTexture) {
    const { access } = entry.storageTexture
    return access === 'read-only' ? 'r' : access === 'read-write' ? 'rw' : 'w'
  }
  return entry?.texture ? 'r' : ''
}

/** What a group's entry binds — a buffer, or the texture its view names; none for an entry the
 *  kit's stand-ins leave empty — and its name: the label, with the range bound. */
function boundOf(resource: unknown): [unknown, string] {
  if (!resource) return [undefined, 'none']
  const range = resource as { buffer?: { label?: string }; offset?: number; size?: number }
  if (range.buffer)
    return [range.buffer, `${range.buffer.label}@${range.offset ?? 0}+${range.size ?? ''}`]
  const view = resource as View
  const { baseMipLevel, mipLevelCount, baseArrayLayer, arrayLayerCount } = view
  const levels = [baseMipLevel, mipLevelCount, baseArrayLayer, arrayLayerCount].join()
  return [view.texture ?? view, `${view.texture?.label ?? 'view'}[${levels}]`]
}

/** The dispatch of `pipeline` over the groups `set` its layout names, over the grid or the
 *  arguments `grid` (`indirect` the buffer they are read from). */
function dispatchedOf(
  pipeline: Pipeline,
  set: readonly unknown[],
  grid: string,
  indirect?: unknown,
): Dispatched {
  const reads = new Set<unknown>(indirect ? [indirect] : []),
    writes = new Set<unknown>()
  const groups = pipeline.layout?.bindGroupLayouts?.length ?? set.length
  let text = `${pipeline.entryPoint} ${grid}`
  for (let k = 0; k < groups; k++) {
    const group = set[k] as Group | undefined
    const entries = [...(group?.entries ?? [])].sort((a, b) => a.binding - b.binding)
    for (const { binding, resource } of entries) {
      const how = accessOf(group?.layout?.entries?.find((entry) => entry.binding === binding))
      const [bound, name] = boundOf(resource)
      if (bound && how.includes('r')) reads.add(bound)
      if (bound && how.includes('w')) writes.add(bound)
      text += ` ${k}.${binding}${how}:${name}`
    }
  }
  const { entryPoint: entry } = pipeline
  return { entry, key: `${entry}:${fnv1a(text).toString(16)}`, reads, writes }
}

/** The dispatches a compute pass took (`commands`), each over the groups set when it ran: a pass
 *  begins with none. */
function dispatchesOf(commands: PassCommands) {
  const set: unknown[] = []
  let pipeline: Pipeline = { entryPoint: '' }
  const dispatched: Dispatched[] = []
  for (const [name, args] of commands) {
    if (name === 'setPipeline') pipeline = args[0] as Pipeline
    else if (name === 'setBindGroup') set[args[0] as number] = args[1]
    else if (name === 'dispatchWorkgroups')
      dispatched.push(dispatchedOf(pipeline, set, `${args[0]}x${args[1] ?? 1}`))
    else if (name === 'dispatchWorkgroupsIndirect') {
      const buffer = args[0] as { label?: string }
      dispatched.push(dispatchedOf(pipeline, set, `${buffer.label}@${args[1]}`, buffer))
    }
  }
  return dispatched
}

/** A runtime of the view probes over the kit's device (`probesRuntime`). */
type Made = Awaited<ReturnType<typeof probesRuntime>>

/** What a world adds to a runtime before its first image (`imagePasses`). */
export type World = (made: Made) => Promise<void> | void

/** A view whose pixels hold three closures: the record of the surfaces holds three, and the
 *  overflow tiles of the closures past the first are listed ahead of the probes, as after the
 *  resolve (`encodeClosureTiles`), until they are there, a hundred images at most. */
export async function threeClosures({ h, rt }: Made) {
  const views = rt.gpu.surfaces!.views()
  rt.gpu.surfaces = {
    views: () => views,
    closures: 3,
    closureNormals: [h.view(), h.view()],
    width: 64,
    height: 64,
    words: h.device.createTexture({ size: [64, 64, 4], format: 'r32uint', usage: 4 }),
  } as unknown as typeof rt.gpu.surfaces
  Object.assign((rt.vis.closures ??= {} as NonNullable<typeof rt.vis.closures>), {
    census: -1,
    shapes: 0,
    compiler: false,
    summed: { frame: -1, revision: -1, shapes: 0 },
    applied: undefined,
    limit: 4,
    countFromMaterial: true,
    most: 3,
    max: 3,
  })
  await stepUntil(
    () => closureTilesOf(rt),
    100,
    async () => {
      encodeClosureTiles(rt, h.encoder)
      await turns(1)
    },
  )
}

/** The room the world's probes take on the kit's device (`ensureBounceFits`). */
const ROOM = { maxStorageBufferBindingSize: 1 << 30, maxBufferSize: 1 << 30 }

/** The world's probes over a floor with their probe cache, following the view probes' settings
 *  (`createGpuBounceProbes`: the engine's own, the kit's device given the room they take): the
 *  maps the view probes' rays read, and their update, which the trace's pass makes over the
 *  probes the pool's pass queued (`queueProbes`). */
export async function probeCache({ h, rt }: Made) {
  Object.assign(h.device.limits, ROOM)
  rt.bounce.probes = await createGpuBounceProbes(
    h.device,
    [0, 0, 0, 8, 0.1, 4],
    { boxes: () => NO_PLACEMENT_BOXES },
    () => rt.lights.buffer!,
    () => viewProbeSettingsOf(rt),
  )
}

/** The pool's pass of an image where the runtime holds the world's probes, as the frame encodes
 *  it before the view probes' trace (`encodeBouncePass`): the levels and the probe cache follow
 *  the view's eye, and the probes it queues are the update the trace's pass makes. */
function queueProbes({ h, rt }: Made) {
  const probes = rt.bounce.probes
  if (!probes) return
  const eye = rt.run.gate.cam.eye
  probes.track(eye, 1)
  probes.encode(h.encoder, eye, skyLightReadOf(rt), surfaceHitReads(rt, h.device), 1)
}

/** The compute passes of the second image of view probes a runtime of the context `options` casts
 *  (`probesRuntime`), in what `world` adds to it, each as its dispatches, in the order they were
 *  encoded: the placement's first. */
export async function imagePasses(options: Record<string, unknown> = {}, world?: World) {
  const made = await probesRuntime(options)
  const { h, rt, encode } = made
  await world?.(made)
  await encode()
  Object.assign(rt.run, { frame: rt.run.frame + 1 })
  queueProbes(made)
  const from = h.computePasses.length
  encodeProbeImage(rt, h.encoder)
  return h.computePasses.slice(from).map(({ commands }) => dispatchesOf(commands))
}

/** Where the `n`-th (from 0) of the dispatches of `key` stands among the keys `head`: -1 where
 *  `head` holds fewer. */
function headIndex(head: readonly string[], key: string, n: number) {
  let at = head.indexOf(key)
  for (let k = 0; k < n && at >= 0; k++) at = head.indexOf(key, at + 1)
  return at
}

/** Whether `a` and `b` share a resource one of them writes. */
const meet = (a: Dispatched, b: Dispatched) =>
  [...a.writes].some((bound) => b.reads.has(bound) || b.writes.has(bound)) ||
  [...b.writes].some((bound) => a.reads.has(bound))

/** The pairs of an image's dispatches (`image`, in the order they were encoded) that the head's
 *  keys (`head`, in its order) list the other way round, and that share a resource one of them
 *  writes: none where the image only cuts the head's passes, every read after the write it read
 *  at the head and before the one it did not. A dispatch the head holds no more of is the
 *  comparison of the keys'. */
export function reorderedConflicts(head: readonly string[], image: readonly Dispatched[]) {
  const seen = new Map<string, number>()
  const at = image.map(({ key }) => {
    const n = seen.get(key) ?? 0
    seen.set(key, n + 1)
    return headIndex(head, key, n)
  })
  const pairs: string[] = []
  for (let i = 0; i < image.length; i++)
    for (let j = i + 1; j < image.length; j++)
      if (at[j]! >= 0 && at[i]! > at[j]! && meet(image[i]!, image[j]!))
        pairs.push(`${image[i]!.entry} before ${image[j]!.entry}`)
  return pairs
}
