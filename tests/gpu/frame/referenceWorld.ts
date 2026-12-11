// The worlds of the reference capture's proof (`reference-capture.gpu.ts`): generated scenes made in
// code, small, opened by `createWorld` on Dawn with the engine's runtime kept, and what each frame
// left in it — the noise's index, the view's revision and camera, the jitter lent, the motion — read
// after the frame, so the proof sees every sample the capture draws.
import { orient2 } from '../../../packages/math/src/vector/vector.ts'
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { WorldOptions } from '../../../packages/sdk-browser/src/session/world/options.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import type { EngineFactory } from '../../../packages/sdk-browser/src/session/engine/factory.ts'
import { noiseFrame } from '../../../packages/sdk-browser/src/frame/render/noiseFrame.ts'
import type { ReferenceOptions } from '../../../packages/sdk-browser/src/frame/reference/referenceMode.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { runtimeKeepingEngine } from '../../kit/device/pagesRuntime.ts'
import { FakeCanvas } from '../../../bench/dawn/page/canvas.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { shownVerdictOf } from '../../../packages/sdk-core/src/modules/stats/engine.ts'
import { PROOF_QUALITY } from '../../kit/device/proofQuality.ts'

/** The canvas: small, every surface still many pixels wide. */
export const SIZE = { width: 96, height: 64 }
/** The camera's field, degrees, and its distance to the plane `z = 0` it faces. */
export const FOV = 40
const DISTANCE = 6

/** What one frame left in the runtime. */
type FrameProbe = {
  verdict: string | null
  /** The verdict of the image the frame put on the canvas: its own, shown with it, or the one an
   *  image drawn for its slot went on with since the frame before (`owedShownVerdict`); none. */
  shown: string | null
  because: string | null
  /** The noise's index after the frame (`noiseFrame`). */
  noise: number
  /** The view's revision and the engine camera's view-projection. */
  view: number
  camera: number[]
  /** The jitter lent to the main view's image, pixels, none at rest (`ViewOverrides.jitter`). */
  lent: number[] | null
  /** The velocity stage's word on the image's motion, where one runs. */
  motion: { moved: boolean; still: boolean } | null
  /** Whether the automatic exposure is still adapting after the frame (`ExposureMeter.moving`), and
   *  the exposure it last read back (`ExposureMeter.last`). */
  adapting: boolean | null
  exposure: number | null
  drawCalls: number
  dispatches: number
  allocated: Record<string, number> | null
}

/** The page raster, its runtime kept (`runtime`), each frame's probe filed in `frames` and each
 *  image read back (`Engine.capture`, a reference's sample each) in `reads`, bottom row first. */
function probedEngine() {
  const { factory, runtime } = runtimeKeepingEngine()
  const frames: FrameProbe[] = []
  const reads: Uint8Array[] = []
  const probed: EngineFactory = (context) => {
    const engine = factory(context)
    const capture = engine.capture.bind(engine)
    engine.capture = async () => {
      const pixels = await capture()
      reads.push(pixels.slice())
      return pixels
    }
    const render = engine.render.bind(engine)
    engine.render = (camera) => {
      render(camera)
      const rt = runtime()!
      const metrics = engine.metrics()
      const lent = rt.views.main.overrides.jitter
      const velocity = rt.gpu.velocity
      frames.push({
        verdict: metrics.frameVerdict ?? null,
        shown: shownVerdictOf(metrics),
        because: metrics.drawnBecause ?? null,
        noise: noiseFrame(rt),
        view: rt.run.gate.revisions.view,
        camera: [...rt.run.gate.cam.viewProjection],
        lent: lent && lent.grid[0]! > 0 ? [...lent.offset] : null,
        motion: velocity?.measured ? { moved: velocity.moved, still: velocity.still } : null,
        adapting: rt.gpu.exposure?.moving ?? null,
        exposure: rt.gpu.exposure?.last ?? null,
        drawCalls: rt.run.gpuDrawCalls,
        dispatches: rt.run.gpuComputeDispatches,
        allocated: metrics.gpuAllocatedByLabel ? { ...metrics.gpuAllocatedByLabel } : null,
      })
    }
    return engine
  }
  return { factory: probed, runtime, frames, reads }
}

export type ProofWorld = Awaited<ReturnType<typeof openWorld>>

/** The most frames a world is drawn to hold its image. */
const HOLD_FRAMES = 640

/** Draws `world` until it holds its image, each frame's work — its reads back among it — landed
 *  before the next (`Engine.flush`), none drawn while a pipeline compiles: no read is left in flight
 *  to grow a readback ring past the one the frame takes, so worlds drawn alike hold alike rings.
 *  Whether it held within `frames`. */
export async function held(world: ReturnType<typeof createWorld>, frames = HOLD_FRAMES) {
  for (let frame = 0; frame < frames; frame++) {
    await compiledFrame(lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
    world.render()
    await sessionOf(world).engine.flush({ image: false })
    if (lastFrameOf(world)?.frameHeld) return true
  }
  return false
}

/**
 * A world on a canvas of `SIZE`, no temporal pass, at a scale of one, in reference mode where
 * `reference` asks it (none: a world never given the option; `false`: the option off), no sky, `more`
 * its other options; `build` adds its scene; the camera faces the plane `z = 0` from `DISTANCE`, and
 * the world is drawn until it holds. `runtime` reads its engine's runtime; `close` disposes of it.
 */
export async function openWorld(
  reference: ReferenceOptions | undefined,
  build: (world: ReturnType<typeof createWorld>) => void,
  more: WorldOptions = {},
) {
  // A canvas of `SIZE` itself, one image pixel a CSS pixel: the page's own are the display's.
  const canvas = new FakeCanvas(document, SIZE, 1) as unknown as HTMLCanvasElement
  document.body.append(canvas)
  const probe = probedEngine()
  const world = createWorld(canvas, {
    quality: PROOF_QUALITY,
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
    ...(reference === undefined ? {} : { reference }),
    engine: probe.factory,
    ...more,
  } as never)
  const close = () => (world.dispose(), canvas.remove())
  await world.ready
  world.scene.sky = {
    sun: false,
    atmosphere: false,
    heightFog: false,
    clouds: false,
    skyLight: false,
  }
  world.scene.background = math.color('#000000')
  build(world)
  await world.awaitPages()
  world.camera.fov = FOV
  world.camera.position.set(0, 0, DISTANCE)
  world.camera.lookAt(0, 0, 0)
  world.camera.updateMatrixWorld(true)
  return {
    world,
    runtime: probe.runtime,
    frames: probe.frames,
    reads: probe.reads,
    held: await held(world),
    close,
  }
}

/** Where the walls' sun stands: upper left, before them. */
export const SUN = [-4, 5, 8] as const

/** A grey wall filling the view at `z = 0`, and a box before it casting on it, under a sun from the
 *  upper left whose disk is `softAngle` degrees across (0: hard shadows). */
export const wall =
  (softAngle = 0, box = true) =>
  (world: ReturnType<typeof createWorld>) => {
    const paint = material.meshStandard({ color: 0x8a8a8a, roughness: 0.9 })
    const back = object.mesh(geometry.box(20, 14, 0.2), paint)
    back.position.set(0, 0, -0.1)
    world.scene.add(back, light.directional({ intensity: 3, position: [...SUN], softAngle }))
    if (!box) return
    const block = object.mesh(geometry.box(1, 1, 1), paint)
    block.position.set(0.3, 0.2, 1)
    world.scene.add(block)
  }

/** A flat white imprint of `width × height` at `z = 0`, turned `turn` degrees about the view's axis,
 *  its left edge at `x`: emission alone, of `glow`, on black. */
export const imprint =
  (x: number, turn = 0, width = 1.5, height = 1.2, glow = 1) =>
  (world: ReturnType<typeof createWorld>) => {
    const paint = material.meshStandard({
      color: 0x000000,
      emissive: 0xffffff,
      emissiveIntensity: glow,
    })
    const shape = object.mesh(geometry.box(width, height, 0.01), paint)
    const radians = turn * DEG2RAD
    // The imprint turned about its own left edge's middle, which stays at `x`.
    shape.position.set(x + (width / 2) * Math.cos(radians), (width / 2) * Math.sin(radians), 0)
    shape.rotation.set(0, 0, radians)
    world.scene.add(shape)
  }

/** The emitter's lamp, a box `depth` deep centred `z` before the wall: its front face a square of
 *  `half` a side each way whose edges fall on pixel boundaries, three pixels from the image's centre
 *  (`pixelOf`), so no sample's sub-pixel offset moves a pixel in or out of it. */
export const LAMP = (() => {
  const [z, depth] = [0.5, 0.1]
  const half = (3 / (SIZE.height / 2)) * (DISTANCE - z - depth / 2) * perspectiveSlope(FOV)
  return { z, depth, half }
})()

/** A small bright emitter before a dim wall, under a dim sun: what the bloom spreads. Its lamp's
 *  edges on pixel boundaries (`LAMP`), the light the bloom spreads is the same at every offset. */
export function emitter(world: ReturnType<typeof createWorld>) {
  wall(0, false)(world)
  const paint = material.meshStandard({
    color: 0x000000,
    emissive: 0xffffff,
    emissiveIntensity: 60,
  })
  const lamp = object.mesh(geometry.box(2 * LAMP.half, 2 * LAMP.half, LAMP.depth), paint)
  lamp.position.set(0, 0, LAMP.z)
  world.scene.add(lamp)
}

/** The display of a world drawn flat: an exposure of one, no tone curve (kept with `curve`),
 *  vignette, local exposure nor bloom, so a pixel shows the light it holds, through the curve alone. */
export function flat(world: ReturnType<typeof createWorld>, curve = false) {
  world.exposure = 1
  if (!curve) world.toneMapping = 'none'
  world.vignette = 0
  // The local exposure pulls each pixel toward the light around it (a contrast of 1 is neutral).
  world.exposureSettings = { localExposureHighlightContrast: 1, localExposureShadowContrast: 1 }
  // The bloom adds a share of every pixel's light to its neighbours', a flat background included.
  world.bloom = { bloomQuality: 'off' }
}

/** Where the plane's point `(x, y)` at depth `z` lands, in pixels from the image's top-left corner. */
export function pixelOf(x: number, y: number, z: number) {
  const half = (DISTANCE - z) * perspectiveSlope(FOV)
  return [
    ((x / (half * (SIZE.width / SIZE.height)) + 1) / 2) * SIZE.width,
    (1 - (y / half + 1) / 2) * SIZE.height,
  ] as const
}

/** The area of the pixel `(px, py)` inside the convex polygon `corners` (pixels). */
export function covered(corners: (readonly [number, number])[], px: number, py: number) {
  let poly: number[][] = [
    [px, py],
    [px + 1, py],
    [px + 1, py + 1],
    [px, py + 1],
  ]
  for (let i = 0; i < corners.length; i++) {
    const [a, b] = [corners[i]!, corners[(i + 1) % corners.length]!]
    const side = (p: readonly number[]) => orient2(a, b, p[0]!, p[1]!)
    const sign = Math.sign(side(corners[(i + 2) % corners.length]!))
    const next: number[][] = []
    for (let k = 0; k < poly.length; k++) {
      const [p, q] = [poly[k]!, poly[(k + 1) % poly.length]!]
      const [sp, sq] = [side(p) * sign, side(q) * sign]
      if (sp >= 0) next.push(p)
      if (sp >= 0 !== sq >= 0) next.push(p.map((v, c) => v + (sp / (sp - sq)) * (q[c]! - v)))
    }
    poly = next
  }
  return (
    Math.abs(
      poly.reduce(
        (s, p, k) =>
          s + p[0]! * poly[(k + 1) % poly.length]![1]! - poly[(k + 1) % poly.length]![0]! * p[1]!,
        0,
      ),
    ) / 2
  )
}

/** A white imprint 1.8 m tall standing 0.1 m above a mirror floor at `y = -1` (`addPlanarReflection`,
 *  its image at the main view's size, unblurred), on black, no light: its left edge at `x`, seen
 *  directly above the floor and reflected in it below. */
export const mirrored = (x: number) => (world: ReturnType<typeof createWorld>) => {
  imprint(x, 0, 1.5, 1.8)(world)
  const floor = object.mesh(
    geometry.box(20, 0.2, 20),
    material.meshStandard({ color: 0xffffff, metalness: 1, roughness: 0 }),
  )
  floor.position.set(0, -1.1, 0)
  world.scene.add(floor)
}

/** The mirror of the floor `mirrored` lays, added to the session once the world draws its scene: its box the
 *  reflection's 20 metres along x, `depth` times that along z, for a floor that reaches farther. */
export const addFloorMirror = (world: ReturnType<typeof createWorld>, depth = 1) =>
  sessionOf(world).addPlanarReflection({
    id: 'floor',
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, depth, 0, 0, -1, 0, 1],
    screenPercentage: 100,
    prefilterRoughness: 0,
  })
