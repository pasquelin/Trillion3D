// Page of the ground grid proof (`guide-grid.gpu.ts`): a world of a floor and a cube at its middle,
// its guides' ground grid at the maintainer's step, seen aslant and grazing the floor, still and
// moving, at two image pixels to the CSS pixel. Each view is read with the grid shown and hidden;
// then the grid's GPU time, pass by pass and the whole image, the grid shown and hidden in turn.
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { Vector3 } from '../../../packages/sdk-core/src/world/math/vector3.ts'
import { project } from '../../kit/device/cameraRig.ts'
import { hypot2 } from '../../../packages/math/src/float/hypot.ts'
import { GUIDE_GRID_PASS } from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { boxOnFloor } from './boxOnFloor.ts'
import { openedSession, proofWorld, settleBy, type WorldSettings } from './proofWorld.ts'

/** The canvas, in CSS pixels, and the image pixels to the CSS pixel. */
export const CANVAS = [640, 360] as const
export const PIXEL_RATIO = 2

/** The views: aslant over the floor, and grazing it, each looking at the cube. */
export const VIEWS = {
  aslant: { position: [5.5, 2.6, 6.5], target: [0, 0.4, 0] },
  grazing: { position: [4.6, 0.32, 5.8], target: [0, 0.35, -1] },
} as const
export type ViewName = keyof typeof VIEWS

/** What a view shows: its image still, grid shown and hidden, and moving, shown — walked slowly then
 *  fast —, each bottom row first; the image pixel of the cube's middle. */
export type ViewReading = {
  shown: Uint8Array
  hidden: Uint8Array
  slow: Uint8Array
  fast: Uint8Array
  cube: [number, number]
  /** The image's size, in pixels. */
  size: [number, number]
}

/** The GPU time of the grid's pass and of the whole image, the grid shown, and of the image, hidden:
 *  the median of each round, rounds taken in turn. */
export type Timing = {
  gridPassMs: number[]
  shownMs: number[]
  hiddenMs: number[]
  /** The HDR composition's pass, a full-screen pass of the same image beside it. */
  compositionMs: number[]
  size: [number, number]
}

type World = ReturnType<typeof proofWorld>['world']

/** `world` drawn until it holds; its image. */
async function held(world: World) {
  const device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
  if (!(await settleBy(device, () => (world.render(), lastFrameOf(world)))))
    throw new Error('the world did not hold')
  return Uint8Array.from(await sessionOf(world).capture())
}

/** `world` drawn `frames` images as its camera walks from `view` towards its target `metres` an
 *  image; its last image. */
async function walking(world: World, view: (typeof VIEWS)[ViewName], metres: number, frames = 24) {
  const [x, y, z] = view.position,
    [tx, , tz] = view.target
  const run = hypot2(tx - x, tz - z)
  for (let k = 0; k < frames; k++) {
    const along = (k * metres) / run
    world.camera.set({
      position: [x + (tx - x) * along, y, z + (tz - z) * along],
      target: [tx + (tx - x) * along, view.target[1], tz + (tz - z) * along],
      fov: 50,
    })
    await settleBy(sessionOf(world).gpuDevice, () => (world.render(), lastFrameOf(world)), 0)
  }
  return Uint8Array.from(await sessionOf(world).capture())
}

/** A world of the floor and the cube, lit, and its grid. */
function furnished(settings: WorldSettings = {}) {
  const opened = proofWorld({ pixelRatio: PIXEL_RATIO, ...settings }, CANVAS)
  const { world } = opened
  boxOnFloor(world, 0)
  world.scene.add(
    light.directional({ intensity: 3, position: [4, 9, 6], castShadow: true }),
    light.hemisphere({ color: '#8aa4ff', groundColor: '#3b2c22', intensity: 0.5 }),
  )
  const grid = world.guides.grid({ step: 0.5 })
  return { ...opened, grid }
}

/** Each view, read. */
export async function views(): Promise<Record<ViewName, ViewReading>> {
  const { world, grid, close, canvas } = furnished()
  try {
    await world.ready
    // Its session open first, in the frames and the time a busy machine takes (`openedSession`):
    // the frames a view is given to hold are counted from there, not from the device's grant.
    await openedSession(world)
    const readings = {} as Record<ViewName, ViewReading>
    for (const name of Object.keys(VIEWS) as ViewName[]) {
      const view = VIEWS[name]
      world.camera.set({ ...view, fov: 50 } as never)
      grid.setVisible(false)
      const hidden = await held(world)
      grid.setVisible(true)
      const shown = await held(world)
      const slow = await walking(world, view, 0.004)
      const fast = await walking(world, view, 0.12)
      world.camera.set({ ...view, fov: 50 } as never)
      world.camera.updateMatrixWorld(true)
      // The middle of the cube's face towards the camera, on the image, bottom row first.
      const at = project(new Vector3(0.3, 0.6, 0.3), world.camera)
      const size: [number, number] = [canvas.width, canvas.height]
      const cube: [number, number] = [
        Math.round(((at.x + 1) / 2) * size[0]),
        Math.round(((at.y + 1) / 2) * size[1]),
      ]
      readings[name] = { shown, hidden, slow, fast, cube, size }
    }
    return readings
  } finally {
    close()
  }
}

/** The median of `values`. */
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? NaN

/** The grid's GPU time: `rounds` rounds of `frames` images walking the aslant view, the grid shown
 *  then hidden, each image's GPU times read. */
export async function timing({ rounds, frames }: { rounds: number; frames: number }) {
  const { world, grid, close, canvas } = furnished({ temporalAntialiasing: true })
  try {
    await world.ready
    // A reader of the frame's time: the session times every image's passes while it is open.
    const time = await world.diagnostic.time.open({ every: 1 })
    const device = (await openedSession(world)).gpuDevice
    const view = VIEWS.aslant
    world.camera.set({ ...view, fov: 50 } as never)
    await held(world)
    const timed: Timing = {
      gridPassMs: [],
      shownMs: [],
      hiddenMs: [],
      compositionMs: [],
      size: [canvas.width, canvas.height],
    }
    for (let round = 0; round < rounds; round++)
      for (const shown of [true, false]) {
        grid.setVisible(shown)
        const pass: number[] = [],
          image: number[] = [],
          composition: number[] = []
        let last = -1
        for (let k = 0; k < frames; k++) {
          // A hair's move an image: every image is drawn, none held.
          world.camera.set({
            position: [view.position[0] + (k & 1) * 1e-4, view.position[1], view.position[2]],
            target: [...view.target],
            fov: 50,
          })
          const metrics = await settleBy(device, () => (world.render(), lastFrameOf(world)), 0)
          const sample = metrics?.gpuPassMs
          if (!sample || sample.frame === last || k < 8) continue
          last = sample.frame
          const ms = sample.passes.find((p) => p.name === GUIDE_GRID_PASS)?.gpuMs
          if (shown && typeof ms === 'number') pass.push(ms)
          const composed = sample.passes.find((p) =>
            p.name.startsWith('Trillion3D HDR composition'),
          )
          if (shown && typeof composed?.gpuMs === 'number') composition.push(composed.gpuMs)
          if (typeof metrics.gpuFrameMs === 'number') image.push(metrics.gpuFrameMs)
        }
        if (shown) timed.gridPassMs.push(median(pass))
        if (shown) timed.compositionMs.push(median(composition))
        ;(shown ? timed.shownMs : timed.hiddenMs).push(median(image))
      }
    time.close()
    return timed
  } finally {
    close()
  }
}
