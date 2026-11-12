// The engine side of the classic atlas proof (`classic-atlas.gpu.ts`). The shadows are the classic maps
// (`shadowVirtualEnable` off), drawn into the atlas and joined to the pool.
// - The scene: a wall, four still casters and a mover before it, under a shadowed sun, a shadowed point lamp and a
//   shadowed spot. The point lamp's six faces and the spot's map are drawn each frame beside the sun's cascades.
// - The play is the same on two engines, each on a device of its own: the view held; the mover's steps; a step in
//   which its surface turns two-sided, so the table holds a two-sided row from then on and the tiers drawn change; more
//   steps, two still frames, and the view held again.
// - Both engines draw on one fixed exposure and one phase of the noise.
// After each step the page reads the image, the suns' and the local lights' masks (word for word), the CPU ray test's
// count of them (`classicAtlasRays.ts`), and the casters' pipelines bound in the last frame that drew shadows: the
// atlas's tiers and the pool raster's, known by their labels.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { Camera } from '../../../packages/sdk-core/src/world/camera/camera.ts'
import { createHash } from 'node:crypto'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { HELD_WITHIN, image, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runtimeKeepingEngine } from '../../kit/device/pagesRuntime.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import * as K from '../../kit/device/sharedSceneProof.ts'
import { untag } from '../../kit/fakeDevice/fakeWebgpuDevice.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import {
  readRays,
  type Caster,
  type Masks,
  type ProofLights,
  type Rays,
} from './classicAtlasRays.ts'

const VIEWPORT: [number, number] = [256, 256]
/** The still casters, the camera 3 m before the wall (`K.cameraFace`). */
const STILL: Caster[] = [
  { x: -0.75, y: 0.5, z: 0.35, half: 0.24 },
  { x: 0.55, y: 0.55, z: 0.45, half: 0.22 },
  { x: -0.5, y: -0.6, z: 0.3, half: 0.26 },
  { x: 0.65, y: -0.5, z: 0.4, half: 0.2 },
]
/** The mover: its row, height and half side, where it starts and its step a frame along x. Its step is wider than twice
 *  the test's margin, so each step uncovers wall the test reads (`trail`). */
const MOVER = { y: 0, z: 0.4, half: 0.22, from: -0.95, step: 0.35 }
/** The mover's steps, the one its surface turns two-sided in, and the still frames after the last. */
const MOVES = 6,
  SWITCH = 4,
  STILL_FRAMES = 2
/** The lights: the sun's travel, the point lamp, the spot. */
const SUN: [number, number, number] = [-0.35, 0.25, -1]
const LAMP: [number, number, number] = [-0.15, 0.25, 1.1]
const SPOT = { at: [0.35, -0.2, 1.7], axis: [-0.15, 0.1, -1], cone: 0.8 } as const
const LIGHTS: ProofLights = { sun: [-SUN[0], -SUN[1], -SUN[2]], point: LAMP, spot: SPOT }

/** The casters with the mover at x = `at`. */
const casters = (at: number): Caster[] => [
  ...STILL,
  { x: at, y: MOVER.y, z: MOVER.z, half: MOVER.half },
]

/** The scene: the wall, the still casters and the mover, which wears a surface of its own (named). */
function scene() {
  const builder = K.batisseur()
  builder.place(G.standardSurface({ color: 0xbbbbbb, roughness: 0.8 }), 'exact-clusters', 4)
  const paint = G.standardSurface({ color: 0x8090a0, roughness: 0.7 })
  for (const { x, y, z, half } of STILL) builder.place(paint, 'exact-clusters', half, [x, y, z])
  const surface = G.standardSurface({ color: 0xa07850, roughness: 0.7 })
  const mover = builder.place(surface, 'exact-clusters', MOVER.half, [MOVER.from, MOVER.y, MOVER.z])
  mover.name = 'mover'
  return { prepared: builder.fini(), surface }
}

/** The three shadowed lights. */
function sceneLights() {
  const lights = createSceneLightStore()
  lights.add({
    ...{ id: 'sun', kind: 'directional', direction: SUN, color: [1, 1, 1] },
    ...{ intensity: 3, angularRadius: 0.01, castsShadow: true },
  })
  lights.add({
    ...{ id: 'lamp', kind: 'point', position: LAMP, color: [1, 0.9, 0.8] },
    ...{ intensity: 6, range: 5, castsShadow: true },
  })
  lights.add({
    ...{ id: 'spot', kind: 'spot', position: [...SPOT.at], direction: [...SPOT.axis] },
    ...{ color: [0.8, 0.9, 1], intensity: 20, range: 6, castsShadow: true },
    ...{ innerConeAngle: 0.45, outerConeAngle: SPOT.cone },
  })
  return lights
}

/** The casters' pipelines by their tier — the atlas's (`vsm.render.atlas.raster.<t>`) and the pool raster's
 *  (`vsm.render.raster<t>`) —, and the tiers a render pass bound one since they were last taken. */
const TIER_LABEL = /^vsm\.render\.(atlas\.raster\.|raster)(\d+)$/
const tierOf = new WeakMap<GPURenderPipeline, { atlas: boolean; tier: number }>()
const bound = { atlas: new Set<number>(), pool: new Set<number>() }
type Tiers = { atlas: number[]; pool: number[] }

/** `device`'s render pipelines named by their tier as they are made, known by their label without the session's tag. */
function namingTiers(device: GPUDevice) {
  const name = (descriptor: GPURenderPipelineDescriptor, made: GPURenderPipeline) => {
    const match = TIER_LABEL.exec(untag(descriptor.label) ?? '')
    if (match) tierOf.set(made, { atlas: match[1] !== 'raster', tier: Number(match[2]) })
    return made
  }
  const make = device.createRenderPipeline.bind(device)
  device.createRenderPipeline = (descriptor) => name(descriptor, make(descriptor))
  const makeAsync = device.createRenderPipelineAsync.bind(device)
  device.createRenderPipelineAsync = async (descriptor) =>
    name(descriptor, await makeAsync(descriptor))
}

/** Every render pass's pipeline noted (`bound`) until the returned call gives the prototype back. */
function watchingPasses() {
  const pass = GPURenderPassEncoder.prototype
  const set = pass.setPipeline
  pass.setPipeline = function (this: GPURenderPassEncoder, pipeline: GPURenderPipeline) {
    const known = tierOf.get(pipeline)
    if (known) (known.atlas ? bound.atlas : bound.pool).add(known.tier)
    return set.call(this, pipeline)
  }
  return () => void (pass.setPipeline = set)
}

const CHANNELS = { r32uint: 1, rg32uint: 2, rgba32uint: 4 } as const

/** The words of every texel of `texture`'s first layer, `channels` a texel, read by a kernel (the masks hold no copy). */
async function maskWords(
  device: GPUDevice,
  texture: GPUTexture,
  kind: 'f32' | 'u32',
  channels: number,
) {
  const view = texture.createView({ dimension: '2d', baseArrayLayer: 0, arrayLayerCount: 1 })
  const read =
    kind === 'f32' ? 'bitcast<vec4u>(textureLoad(mask,id.xy,0))' : 'textureLoad(mask,id.xy,0)'
  const code = `@group(0) @binding(0) var mask:texture_2d<${kind}>;
@group(0) @binding(1) var<storage,read_write> words:array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 let size=textureDimensions(mask);
 if(any(id.xy>=size)){return;}
 let texel=${read};
 for(var c=0u;c<${channels}u;c++){words[(id.y*size.x+id.x)*${channels}u+c]=texel[c];}
}`
  const pipeline = device.createComputePipeline(autoKernel(device.createShaderModule({ code })))
  const groups = [ceilDiv(texture.width, 8), ceilDiv(texture.height, 8)] as const
  const bytes = texture.width * texture.height * channels * 4
  return computeReadback(device, pipeline, bytes, groups, { inputs: [view], words: 'u32' })
}

/** The masks of `runtime`'s last frame: the suns' and the one-pass projection's local lights'. */
async function masksOf(device: GPUDevice, runtime: WebgpuPagesRuntime | undefined): Promise<Masks> {
  const mask = runtime?.lights.vsm?.mask
  if (!mask?.locals) throw new Error('no local lights’ mask: the lamps drew no shadow')
  const channels = CHANNELS[mask.localFormat]
  const [suns, locals] = [
    await maskWords(device, mask.suns, 'f32', 1),
    await maskWords(device, mask.locals, 'u32', channels),
  ]
  return { width: mask.suns.width, suns, locals, channels }
}

const digest = (...words: ArrayLike<number>[]) => {
  const hash = createHash('sha256')
  for (const w of words) hash.update(Uint32Array.from(w))
  return hash.digest('hex').slice(0, 16)
}

/** What a step left: its image's digest, its masks', the tiers its last frame bound, the test's count of its masks. */
export type Step = { image: string; masks: string; tiers: Tiers } & Rays

const byNumber = (p: number, q: number) => p - q

/** The engine's context of a play: classic shadows, the view at one fixed exposure and one phase of the noise. */
const engineOptions = () =>
  ({
    ...{ sceneLights: sceneLights(), pixelError: 1, maxResidentPages: 64 },
    ...{ viewport: [...VIEWPORT], renderScale: 1, shadowVirtualEnable: false },
    // One exposure and one phase of the noise on both engines, whenever each holds.
    ...{ exposureMethod: 'manual', exposureApplyPhysicalCamera: false },
    freezeTemporalSequences: true,
  }) as Parameters<typeof K.engine>[3]

/** What a play on `device` keeps of each step (`keep`: its image, the masks `runtime` left, the mover now at x = `now`,
 *  before its step at `before`), and `taken`, run after each frame: the tiers of a frame that drew shadows, the sets
 *  emptied for the next. */
function stepsOn(device: GPUDevice, runtime: () => WebgpuPagesRuntime | undefined, camera: Camera) {
  const steps: Record<string, Step> = {}
  let last: Tiers = { atlas: [], pool: [] }
  const taken = () => {
    if (bound.atlas.size + bound.pool.size > 0)
      last = { atlas: [...bound.atlas].sort(byNumber), pool: [...bound.pool].sort(byNumber) }
    bound.atlas.clear()
    bound.pool.clear()
  }
  const keep = async (name: string, pixels: ArrayLike<number>, now: number, before?: number) => {
    taken()
    const masks = await masksOf(device, runtime())
    const then = before === undefined ? undefined : casters(before)
    const rays = readRays(masks, camera, VIEWPORT, LIGHTS, casters(now), then)
    const [shot, masked] = [digest(pixels), digest(masks.suns, masks.locals)]
    steps[name] = { image: shot, masks: masked, tiers: last, ...rays }
  }
  return { steps, taken, keep }
}

/** One play on `device`: the view held, the mover's steps (its surface turned two-sided at `SWITCH`), the still frames,
 *  the view held again. */
async function play(device: GPUDevice, events: unknown[]) {
  namingTiers(device)
  const { prepared, surface } = scene()
  const { factory, runtime } = runtimeKeepingEngine()
  const { backend, canvas } = K.engine(
    prepared,
    device,
    (e) => void events.push(e),
    engineOptions(),
    factory,
  )
  const camera = K.cameraFace()
  const { steps, taken, keep } = stepsOn(device, runtime, camera)
  let at = MOVER.from
  const held = async (name: string) => {
    const frame = await untilHeld(backend, camera, taken, HELD_WITHIN)
    if (!frame.held) throw new Error(`${name}: the view never held`)
    await keep(name, frame.settled, at)
  }
  const shot = async () => (await image(backend, camera)).pixels
  try {
    await backend.prepare()
    await held('opened')
    for (let k = 1; k <= MOVES; k++) {
      // The step the table first holds a two-sided row in: the mover drawn by both faces from now on.
      if (k === SWITCH) G.sided(surface, G.DOUBLE_SIDE)
      const before = at
      at = MOVER.from + k * MOVER.step
      const move = new Matrix4().makeTranslation(at, MOVER.y, MOVER.z)
      backend.setTransform!('mover', K.toApiMatrix(move))
      await keep(k === SWITCH ? 'switched' : `moved ${k}`, await shot(), at, before)
    }
    for (let k = 1; k <= STILL_FRAMES; k++) await keep(`still ${k}`, await shot(), at)
    await held('stopped, held')
    return { steps }
  } finally {
    await K.release(backend, canvas, prepared)
  }
}

/** A play's steps, by name in their order. */
export type ClassicPlay = { steps: Record<string, Step> }
export type ClassicAtlasProof = { first: ClassicPlay; again: ClassicPlay }

/** Both plays, each on a device of its own: a compiled pipeline is its device's. */
export const run = () =>
  runOnDevice<ClassicAtlasProof>(async (device, events, result) => {
    const restore = watchingPasses()
    const other = await openGpuDevice()
    try {
      if (!other) throw new Error('no second device')
      result.first = await play(device, events)
      result.again = await play(other.device, events)
    } finally {
      restore()
      await other?.fermer()
    }
  })
