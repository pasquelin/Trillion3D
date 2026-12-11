// The engine side of the meshes' fields proof (`mesh-probes.gpu.ts`): a world of the scene (`meshProbesScene.ts`) opened on Dawn lit by the sun, held at
// a pose that sees the ground under the overhanging block, its image captured and, from the runtime the engine kept, the lists of the rays the
// view probes left to the scene stage and of those the meshes' fields stage traced, counted by the GPU (the lists are storage buffers, not copy sources).
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import type { CameraPose } from '../../../packages/sdk-core/src/contracts/base.ts'
import { runtimeKeepingEngine } from '../../kit/device/pagesRuntime.ts'
import { measurementSdk, proofCanvas } from '../../kit/device/renderHarness.ts'
import { listenToWorldDevices } from '../../kit/device/worldErrors.ts'
import { CAUSE } from '../../../packages/sdk-browser/src/diagnostic/why/names.ts'
import { settle } from '../world/proofWorld.ts'
import { meshProbesManifest } from './meshProbesScene.ts'
import { inTurn } from '../../kit/turns.ts'

/** The size of the image, as the scene-trace proof's. */
export const SIZE: [number, number] = [320, 240]

/** The eye, level with the gap under the block (the block's underside is a metre up), a few metres from it, looking along the ground: it sees the ground under the block's edge. */
export const POSE: CameraPose = {
  position: [0, 0.6, 10],
  target: [0, 0.8, 0],
  fov: 50,
  near: 0.1,
  far: 100,
}

/** A world of the scene: its meshes built with their distance fields or not (`fields`), the view probes tracing them or not (`trace`: `meshFieldTrace` and
 *  `viewProbeMeshFieldTrace` both); `invalidate`, the settled view asked again by the world's own invalidate alone (`world.invalidate`), the setting
 *  untouched, before the turn (`turn`). */
export type MeshProbesCase = {
  fields: boolean
  trace: boolean
  turn?: boolean
  invalidate?: boolean
}

/** What a case read: its image (RGBA, bottom row first), the rays the screen left to the scene stage and those the meshes' fields stage traced,
 *  the devices' errors and why the world was not ready for the counts. */
export type MeshProbesReading = {
  held: boolean
  pixels: number[]
  /** Its image once an invalidate alone redrew the still view (`MeshProbesCase.invalidate`). */
  invalidated?: number[]
  /** Its image once the setting is turned off under the still view (`MeshProbesCase.turn`). */
  turnedOff?: number[]
  sceneRays: number
  meshRays: number
  errors: string[]
  missing?: string
}

/** The word at `index` of `buffer`, read by a compute pass into a buffer that can be copied from. */
async function wordOf(device: GPUDevice, buffer: GPUBuffer, index: number) {
  const module = device.createShaderModule({
    code: `@group(0) @binding(0) var<storage,read> list:array<u32>;
@group(0) @binding(1) var<storage,read_write> word:array<u32>;
@compute @workgroup_size(1) fn main(){word[0]=list[${index}];}`,
  })
  const pipeline = await device.createComputePipelineAsync(autoKernel(module))
  return (await computeReadback(device, pipeline, 4, 1, { inputs: [{ buffer }], words: 'u32' }))[0]!
}

/** The world of `kind` opened, held at `POSE` and read. */
export async function drawCase({
  fields,
  trace,
  turn,
  invalidate,
}: MeshProbesCase): Promise<MeshProbesReading> {
  const sink = await listenToWorldDevices()
  const { openMeasuredWorld } = await measurementSdk()
  const { factory, runtime } = runtimeKeepingEngine()
  const canvas = proofCanvas('mesh-probes')
  const world = await openMeasuredWorld(canvas, {
    manifestUrl: meshProbesManifest(fields),
    scope: 'full',
    interactive: false,
    width: SIZE[0],
    height: SIZE[1],
    pixelRatio: 1,
    pixelError: 0,
    maxResidentPages: 100000,
    temporalAntialiasing: false,
    engine: factory,
    meshFieldTrace: trace,
    viewProbeMeshFieldTrace: trace,
    freezeTemporalSequences: !!turn,
  })
  try {
    world.addLight(SUN)
    world.setPose(POSE)
    await world.awaitPages()
    const held = (await settle(world, POSE)) !== null
    const pixels = Array.from(new Uint8Array(await world.capture()))
    const rt = runtime()
    const probes = rt?.gpu.viewProbes
    const device = rt?.gpu.device
    const reading: MeshProbesReading = {
      held,
      pixels,
      sceneRays: 0,
      meshRays: 0,
      errors: sink.errors,
    }
    if (!device || !probes) {
      reading.missing = 'the view probes cast no image'
      return reading
    }
    // The head of a list is its indirect arguments (three words), then its count.
    reading.sceneRays = await wordOf(device, probes.resources.sceneRays, 3)
    reading.meshRays = await wordOf(device, probes.resources.meshRays, 3)
    if (invalidate) {
      // The world's own invalidate (`world.invalidate`), which moves no revision: a page asks a frame, and
      // the settled view holds its image. A revision moved by hand would be a change of the view, which
      // every temporal history follows again (`imagesSinceChange`), the reflections' among them.
      world.invalidate()
      reading.held &&= (await settle(world, POSE)) !== null
      reading.invalidated = Array.from(new Uint8Array(await world.capture()))
    }
    if (turn) {
      world.setMeshFieldTrace('meshFieldTrace', false)
      rt!.run.gate.resourcesChanged(CAUSE.invalidate)
      reading.held &&= (await settle(world, POSE)) !== null
      reading.turnedOff = Array.from(new Uint8Array(await world.capture()))
    }
    return reading
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** Every case of `cases`, one world after the other. */
export const run = (cases: MeshProbesCase[]) => inTurn(cases, drawCase)
