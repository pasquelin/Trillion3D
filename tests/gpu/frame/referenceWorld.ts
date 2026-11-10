// The worlds of the reference capture's proof (`reference-capture.gpu.ts`): generated scenes made in
// code, small, opened by `createWorld` on Dawn with the engine's runtime kept, and what each frame
// left in it — the noise's index, the view's revision and camera, the jitter lent, the motion — read
// after the frame, so the proof sees every sample the capture draws.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import type { EngineFactory } from '../../../packages/sdk-browser/src/session/engine/factory.ts'
import { noiseFrame } from '../../../packages/sdk-browser/src/frame/render/noiseFrame.ts'
import type { ReferenceOptions } from '../../../packages/sdk-browser/src/frame/reference/referenceMode.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { runtimeKeepingEngine } from '../../kit/device/pagesRuntime.ts'
import { FakeCanvas } from '../../../bench/dawn/page/canvas.ts'
import { settleBy } from '../world/proofWorld.ts'

/** The canvas: small, every surface still many pixels wide. */
export const SIZE = { width: 96, height: 64 }
/** The camera's field, degrees, and its distance to the plane `z = 0` it faces. */
export const FOV = 40
export const DISTANCE = 6

/** What one frame left in the runtime. */
export type FrameProbe = {
  verdict: string | null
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
  drawCalls: number
  dispatches: number
  allocated: Record<string, number> | null
}

/** The page raster, its runtime kept, each frame's probe filed in `frames`. */
function probedEngine() {
  const { factory, runtime } = runtimeKeepingEngine()
  const frames: FrameProbe[] = []
  const probed: EngineFactory = (context) => {
    const engine = factory(context)
    const render = engine.render.bind(engine)
    engine.render = (camera) => {
      render(camera)
      const rt = runtime()!
      const metrics = engine.metrics()
      const lent = rt.views.main.overrides.jitter
      const velocity = rt.gpu.velocity
      frames.push({
        verdict: metrics.frameVerdict ?? null,
        because: metrics.drawnBecause ?? null,
        noise: noiseFrame(rt),
        view: rt.run.gate.revisions.view,
        camera: [...rt.run.gate.cam.viewProjection],
        lent: lent && lent.grid[0]! > 0 ? [...lent.offset] : null,
        motion: velocity?.measured ? { moved: velocity.moved, still: velocity.still } : null,
        drawCalls: rt.run.gpuDrawCalls,
        dispatches: rt.run.gpuComputeDispatches,
        allocated: metrics.gpuAllocatedByLabel ? { ...metrics.gpuAllocatedByLabel } : null,
      })
    }
    return engine
  }
  return { factory: probed, frames }
}

export type ProofWorld = Awaited<ReturnType<typeof openWorld>>

/** Draws `world` until it holds its image; whether it did. */
export const held = async (world: ReturnType<typeof createWorld>) =>
  !!(await settleBy(
    () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined),
    () => (world.render(), lastFrameOf(world)),
  ))

/**
 * A world on a canvas of `SIZE`, no temporal pass, at a scale of one, in reference mode where
 * `reference` asks it (none: a world never given the option; `false`: the option off), no sky, `more`
 * its other options; `build` adds its scene; the camera faces the plane `z = 0` from `DISTANCE`, and
 * the world is drawn until it holds. `close` disposes of it.
 */
export async function openWorld(
  reference: ReferenceOptions | undefined,
  build: (world: ReturnType<typeof createWorld>) => void,
  more: Record<string, unknown> = {},
) {
  // A canvas of `SIZE` itself, one image pixel a CSS pixel: the page's own are the display's.
  const canvas = new FakeCanvas(document, SIZE, 1) as unknown as HTMLCanvasElement
  document.body.append(canvas)
  const probe = probedEngine()
  const world = createWorld(canvas, {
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
  return { world, frames: probe.frames, held: await held(world), close }
}

/** A grey wall filling the view at `z = 0`, and a box before it casting on it, under a sun from the
 *  upper left whose disk is `softAngle` degrees across (0: hard shadows). */
export const wall =
  (softAngle = 0, box = true) =>
  (world: ReturnType<typeof createWorld>) => {
    const paint = material.meshStandard({ color: 0x8a8a8a, roughness: 0.9 })
    const back = object.mesh(geometry.box(20, 14, 0.2), paint)
    back.position.set(0, 0, -0.1)
    world.scene.add(back, light.directional({ intensity: 3, position: [-4, 5, 8], softAngle }))
    if (!box) return
    const block = object.mesh(geometry.box(1, 1, 1), paint)
    block.position.set(0.3, 0.2, 1)
    world.scene.add(block)
  }

/** A flat white card of `width × height` at `z = 0`, turned `turn` degrees about the view's axis,
 *  its left edge at `x`: emission alone, on black. */
export const card =
  (x: number, turn = 0, width = 1.5, height = 1.2) =>
  (world: ReturnType<typeof createWorld>) => {
    const paint = material.meshStandard({
      color: 0x000000,
      emissive: 0xffffff,
      emissiveIntensity: 1,
    })
    const shape = object.mesh(geometry.box(width, height, 0.01), paint)
    const radians = turn * DEG2RAD
    // The card turned about its own left edge's middle, which stays at `x`.
    shape.position.set(x + (width / 2) * Math.cos(radians), (width / 2) * Math.sin(radians), 0)
    shape.rotation.set(0, 0, radians)
    world.scene.add(shape)
  }

/** A small bright emitter before a dim wall, under a dim sun: what the bloom spreads. */
export function emitter(world: ReturnType<typeof createWorld>) {
  wall(0, false)(world)
  const paint = material.meshStandard({
    color: 0x000000,
    emissive: 0xffffff,
    emissiveIntensity: 60,
  })
  const lamp = object.mesh(geometry.box(0.4, 0.4, 0.1), paint)
  lamp.position.set(0, 0, 0.5)
  world.scene.add(lamp)
}

/** The display of a world drawn flat: an exposure of one, no tone curve, vignette, local exposure
 *  nor bloom, so a pixel shows the light it holds. */
export function flat(world: ReturnType<typeof createWorld>) {
  world.exposure = 1
  world.toneMapping = 'none'
  world.vignette = 0
  world.exposureSettings = { localExposureHighlightContrast: 1, localExposureShadowContrast: 1 }
  world.bloom = { bloomQuality: 'off' }
}
