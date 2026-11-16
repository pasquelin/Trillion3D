// Page of the single-layer water proof (`single-layer.gpu.ts`): a world opened by `createWorld` on Dawn, over a black
// background, with nothing of the display chain that would change a flat colour (`flatWorld`), seen straight down: an
// unlit floor and single-layer water over it — pure water that absorbs, polished, its reflection off — lit by a sun; then
// the same cut by an exclusion volume over its right side, under a blended pane with the volume in the world and the
// front pass drawn, and beside a blended pane whose fog is laid per vertex (`singleLayerCases.ts`). Each case's held
// image is read at three pixels of its middle row, and what the devices said while it was drawn is kept (`watchDevices`),
// with when the world was ready, drew its first frame and held its image.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { Material } from '../../../packages/sdk-core/src/world/material/material.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { lastFrameOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { watchDevices, type Heard } from '../../kit/device/deviceWatch.ts'
import { flatWorld, frame, imageOf, type World } from '../world/appendProof.ts'
import {
  BACKGROUND,
  CASES,
  FLOOR,
  PANE,
  VOLUME,
  WATER,
  type WaterCase,
} from './singleLayerCases.ts'

/** Straight down from 8 m: the image's right is the world's +x, its middle row the line z = 0. */
const LOOK = { eye: [0, 8, 0], at: [0, 0, 0] }

/** A horizontal square of `side` metres at height `y`, facing up, worn with `paint`. */
function flat(side: number, y: number, paint: Material) {
  const mesh = object.mesh(geometry.plane(side, side), paint)
  mesh.rotation.x = -HALF_PI
  mesh.position.y = y
  return mesh
}

/** The water's material: a graph wired to the water's outputs, pure water absorbing `WATER.absorption` per centimetre. */
function waterMaterial() {
  const g = material.graph('surface'),
    [r, gr, b] = WATER.absorption
  g.output('baseColor', g.constant(0, 0, 0))
  g.output('opacity', g.constant(0))
  g.output('scatteringCoefficients', g.constant(0, 0, 0))
  g.output('absorptionCoefficients', g.constant(r, gr, b))
  g.output('roughness', g.constant(WATER.roughness))
  return material.meshStandard({ graph: g })
}

/** What `kase` holds, added to `world`, and its settings. */
function build(world: World, kase: WaterCase) {
  world.singleLayerWater = { singleLayerWaterReflection: 'disabled' }
  if (kase.fold) world.hiz = { hizFoldTransparents: true }
  world.scene.add(light.directional({ intensity: 2, position: [6, 6, 0] }))
  world.scene.add(flat(80, FLOOR.height, material.meshBasic({ color: FLOOR.color })))
  world.scene.add(flat(40, WATER.height, waterMaterial()))
  if (kase.volume) {
    const volume = object.waterExclusion()
    volume.scale.set(VOLUME.to - VOLUME.from, 2, 80)
    volume.position.set((VOLUME.from + VOLUME.to) / 2, WATER.height, 0)
    world.scene.add(volume)
  }
  if (kase.pane !== 'none') {
    const pane = material.meshBasic({
      color: PANE.color,
      transparent: true,
      opacity: PANE.opacity,
      computeFogPerPixel: kase.pane === 'pixel',
    })
    world.scene.add(flat(2 * PANE.half, PANE.height, pane))
  }
}

/** What a case read: its three pixels (a quarter, a half and three quarters across the middle row), or why none was
 *  read; what the engine and the bench wrote on the console's warnings and errors; what the devices said; and when, in
 *  milliseconds from the world's creation, it was ready, drew its first frame and held its image (`ms`). */
export type CaseReading = Heard & {
  name: string
  left?: number[]
  centre?: number[]
  right?: number[]
  failed?: string
  said: string[]
  ms: Timings
}

/** When a world got there, in milliseconds from its creation: ready (`world.ready`), its first frame drawn (none before its
 *  session opened: the device's grant and the kept benchmark result read, the programs its first image binds compiled), its image held. */
type Timings = { ready?: number; firstFrame?: number; held?: number }

/** Records in `ms` when `world` draws its first frame (`since` its creation), looked for every 20 ms; returns the watch's end. */
function watchFirstFrame(world: World, since: () => number, ms: Timings) {
  const timer = setInterval(() => {
    if (!lastFrameOf(world)) return
    ms.firstFrame = since()
    clearInterval(timer)
  }, 20)
  return () => clearInterval(timer)
}

/** Runs `work` with the console's warnings and errors kept in `said` as well. */
async function hearingConsole<T>(said: string[], work: () => Promise<T>) {
  const { warn, error } = console
  const keep =
    (write: (...args: unknown[]) => void) =>
    (...args: unknown[]) => {
      said.push(args.map(String).join(' '))
      write(...args)
    }
  console.warn = keep(warn)
  console.error = keep(error)
  try {
    return await work()
  } finally {
    console.warn = warn
    console.error = error
  }
}

/** `kase` drawn in a world of its own until its image is held, read, and the world given back. */
async function drawCase(
  kase: WaterCase,
  watch: ReturnType<typeof watchDevices>,
): Promise<CaseReading> {
  const began = performance.now(),
    ms: Timings = {},
    since = () => Math.round(performance.now() - began)
  const { world, canvas, ready } = flatWorld(BACKGROUND),
    said: string[] = []
  const stopWatch = watchFirstFrame(world, since, ms)
  try {
    const read = await hearingConsole(said, async () => {
      await ready
      ms.ready = since()
      build(world, kase)
      world.camera.up.set(0, 0, -1)
      await frame(world, LOOK)
      ms.held = since()
      const { body, w, h } = await imageOf(world)
      const at = (across: number) => {
        const i = ((h >> 1) * w + Math.round(across * (w - 1))) * 4
        return [body[i], body[i + 1], body[i + 2]]
      }
      return { left: at(0.25), centre: at(0.5), right: at(0.75) }
    })
    return { name: kase.name, ...read, said, ms, ...watch.take() }
  } catch (error) {
    return { name: kase.name, failed: String(error), said, ms, ...watch.take() }
  } finally {
    stopWatch()
    world.dispose()
    canvas.remove()
  }
}

/** Every case, one world each. The water's, the front's and the object shadow's stages are counted whole. */
export async function run() {
  const watch = watchDevices((name) => /fsWater|fsFront|fsObjectShadow/.test(name))
  const cases: CaseReading[] = []
  for (const kase of CASES) cases.push(await drawCase(kase, watch))
  return { cases }
}
