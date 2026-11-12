// The engine side of the classic atlas proof (`classic-atlas.gpu.ts`). The shadows are the classic maps
// (`shadowVirtualEnable` off), drawn into the atlas and joined to the pool.
// - The scene: a wall, four still casters and a mover before it, under a shadowed sun, a shadowed point lamp and a
//   shadowed spot. The point lamp's six faces and the spot's map are drawn each frame beside the sun's cascades.
// - The play is the same on two engines, each on a device of its own: the view drawn steady (a fixed count of frames:
//   a classic view never rests, `STEADY_FRAMES`); the mover's steps; a step in which its surface turns two-sided, so the
//   table holds a two-sided row from then on and the tiers drawn change; more steps, two still frames, and the view
//   drawn steady again.
// - Both engines draw on one fixed exposure and one phase of the noise.
// - Every wait is bounded in frames and named: a frame waits for the compiles in flight `COMPILE_FRAMES` frames at most,
//   then the play fails naming them and the refused ones. A line is printed as each step starts and ends.
// After each step the page reads the image, the suns' and the local lights' masks (word for word), the CPU ray test's
// count of them (`classicAtlasRays.ts`), whether the engine held the frame (and the hold's reasons where a steady step
// did not), and the casters' pipelines bound in the last frame that drew shadows (`classicAtlasTiers.ts`).
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { Camera } from '../../../packages/sdk-core/src/world/camera/camera.ts'
import { createHash } from 'node:crypto'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { runtimeKeepingEngine, whyRecorder } from '../../kit/device/pagesRuntime.ts'
import type { Engine } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import {
  heldCompiles,
  lastProgramAsked,
  pipelinesSettled,
  takeRefusals,
} from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import * as K from '../../kit/device/sharedSceneProof.ts'
import { namingTiers, takeTiers, watchingPasses, type Tiers } from './classicAtlasTiers.ts'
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
export type Step = { image: string; masks: string; tiers: Tiers } & Rays & {
    /** Whether the engine held the step's frame, and, at a steady step it did not, the hold's reasons. */
    held: boolean
    why?: unknown
  }

/** The engine's context of a play: classic shadows, the view at one fixed exposure and one phase of the noise, its
 *  reasons for drawing each image recorded (`why`). */
const engineOptions = (why: ReturnType<typeof whyRecorder>['why']) =>
  ({
    ...{ sceneLights: sceneLights(), pixelError: 1, maxResidentPages: 64 },
    ...{ viewport: [...VIEWPORT], renderScale: 1, shadowVirtualEnable: false },
    // One exposure and one phase of the noise on both engines, at whatever image each is read.
    ...{ exposureMethod: 'manual', exposureApplyPhysicalCamera: false },
    ...{ freezeTemporalSequences: true, why },
  }) as Parameters<typeof K.engine>[3]

/** The animation frames a frame waits, at most, for the compiles in flight on its device, refused ones retried
 *  included: past them the play fails naming them. */
const COMPILE_FRAMES = 600
/**
 * The frames a still view is drawn before it is read. A classic view never rests: its maps are drawn again each
 * image, so its shadows never count as settled (`vsmUnsettled`, `landedRendered`). So the proof reads it after a
 * fixed count of frames, the same on both devices: past the sixty or so images the histories forget a change in
 * (`HELD_WITHIN`'s reason). Whether the view held is printed, with the hold's reasons where it did not.
 */
const STEADY_FRAMES = 72

/** A frame of `backend` drawn in an animation frame once no compile is in flight on `device`, `COMPILE_FRAMES` at
 *  most (`step` names the wait that failed): its pixels where `read` (none kept otherwise) and whether the engine held
 *  it. */
async function drawn(
  backend: Engine,
  device: GPUDevice,
  camera: Camera,
  step: string,
  read: boolean,
) {
  for (let k = 0; ; k++) {
    await animationFrame()
    if (!pipelinesSettled(device)) break
    if (k === COMPILE_FRAMES) {
      const refused = takeRefusals(device)
      const flight = { held: heldCompiles(device), last: lastProgramAsked(device), refused }
      throw new Error(`${step}: compiles in flight for ${k} frames: ${JSON.stringify(flight)}`)
    }
  }
  backend.render(camera)
  backend.cpuFrameEnd()
  await backend.flush({ image: read })
  const held = !!backend.metrics().frameHeld
  return { pixels: read ? await backend.capture() : new Uint8Array(0), held }
}

/** What a play on `device` keeps of each step (`keep`: its image, the masks `runtime` left, the mover now at x = `now`,
 *  before its step at `before`), and `taken`, run after each frame: the tiers of a frame that drew shadows, the sets
 *  emptied for the next. */
function stepsOn(device: GPUDevice, runtime: () => WebgpuPagesRuntime | undefined, camera: Camera) {
  const steps: Record<string, Step> = {}
  let last: Tiers = { atlas: [], pool: [] }
  const taken = () => void (last = takeTiers() ?? last)
  const keep = async (name: string, frame: Drawn, now: number, before?: number) => {
    taken()
    const masks = await masksOf(device, runtime())
    const then = before === undefined ? undefined : casters(before)
    const rays = readRays(masks, camera, VIEWPORT, LIGHTS, casters(now), then)
    const [shot, masked] = [digest(frame.pixels), digest(masks.suns, masks.locals)]
    steps[name] = { image: shot, masks: masked, tiers: last, held: frame.held, ...rays }
  }
  return { steps, taken, keep }
}

type Drawn = Awaited<ReturnType<typeof drawn>>

/** One play on `device` (`name`): the view drawn steady, the mover's steps (its surface turned two-sided at `SWITCH`),
 *  the still frames, the view drawn steady again. A line is printed as each step starts and ends, naming the play. */
async function play(device: GPUDevice, events: unknown[], name: string) {
  namingTiers(device)
  const { prepared, surface } = scene()
  const { factory, runtime } = runtimeKeepingEngine()
  const { why, whyNotHeld } = whyRecorder()
  const options = engineOptions(why)
  const hear = (e: unknown) => void events.push(e)
  const { backend, canvas } = K.engine(prepared, device, hear, options, factory)
  const camera = K.cameraFace()
  const { steps, taken, keep } = stepsOn(device, runtime, camera)
  const say = (step: string, when: string) => console.log(`[classic-atlas] ${name} ${step} ${when}`)
  const frame = async (step: string, read = true) => {
    const made = await drawn(backend, device, camera, `${name} ${step}`, read)
    taken()
    return made
  }
  let at = MOVER.from
  const steady = async (step: string) => {
    say(step, 'starts')
    for (let k = 1; k < STEADY_FRAMES; k++) await frame(step, false)
    const last = await frame(step)
    await keep(step, last, at)
    if (!last.held) steps[step]!.why = whyNotHeld()
    say(step, 'ends')
  }
  const step = async (label: string, before?: number) => {
    say(label, 'starts')
    await keep(label, await frame(label), at, before)
    say(label, 'ends')
  }
  try {
    say('prepare', 'starts')
    await backend.prepare()
    await steady('opened, steady')
    for (let k = 1; k <= MOVES; k++) {
      // The step the table first holds a two-sided row in: the mover drawn by both faces from now on.
      if (k === SWITCH) G.sided(surface, G.DOUBLE_SIDE)
      const before = at
      at = MOVER.from + k * MOVER.step
      const move = new Matrix4().makeTranslation(at, MOVER.y, MOVER.z)
      backend.setTransform!('mover', K.toApiMatrix(move))
      await step(k === SWITCH ? 'switched' : `moved ${k}`, before)
    }
    for (let k = 1; k <= STILL_FRAMES; k++) await step(`still ${k}`)
    await steady('stopped, steady')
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
      result.first = await play(device, events, 'first')
      result.again = await play(other.device, events, 'again')
    } finally {
      restore()
      await other?.fermer()
    }
  })
