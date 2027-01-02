// Page of the thin water's cost (`bench/dawn/costs/thinWaterCost.ts`, `thin-water-cost.gpu.ts`): one world, its bed, its post and its
// sky the same all along, that takes each case's water in turn. `run` keeps every pass of each image the GPU timed, about one in two, by
// case and round; `coverage` counts the pixels each case's water draws, a flat colour in its place.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { WaterSurface } from '../../../packages/sdk-core/src/fluids/waterSurface.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { Material } from '../../../packages/sdk-core/src/world/material/material.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import {
  drawnFromIn,
  lastFrameOf,
  readySessionOf,
  sessionOf,
} from '../../../packages/sdk-browser/src/session/world/session.ts'
import { WATER_CAUSTICS_PASS } from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import { flat as flatImage } from '../frame/referenceWorld.ts'
import { frame, settled } from '../world/appendProof.ts'
import { proofWorld, settleBy, type WorldSettings } from '../world/proofWorld.ts'
import { waterMaterial } from './waterTargetSizePage.ts'
import {
  BEHIND,
  CASES,
  COVERAGE_SIZE,
  FIELD,
  LOOK,
  sideOf,
  stones,
  type Case,
} from './thinWaterCostScene.ts'

type Size = readonly [number, number]

/** How far the bed lies under the water, in metres. */
const DEPTH = 1.2
/** The most cuts a side of the water has, and the cuts a metre: ten centimetres each, eight to the shortest wave. */
const MOST_CUTS = 256,
  CUTS = 10

/** The waves of the pool: a calm lake's, the shortest eighty centimetres long. */
const lakeWaves = () =>
  new WaterSurface({
    level: 0,
    waves: [
      { direction: [1, 0.3], wavelength: 2.3, amplitude: 0.02, steepness: 0.3 },
      { direction: [0.2, 1], wavelength: 1.7, amplitude: 0.014, steepness: 0.3 },
      { direction: [-0.9, 0.5], wavelength: 1.1, amplitude: 0.008, steepness: 0.3 },
      { direction: [-0.6, -0.8], wavelength: 0.83, amplitude: 0.005, steepness: 0.3 },
    ],
  })

/** What the water draws in the measure: all it has by default, its light patterns and its ripples besides. */
export const DRAWING = { thinWaterCaustics: true, thinWaterRipples: true } as const

/** The bed with its stones, and the post that stands through the surface. */
function furnish(world: ReturnType<typeof proofWorld>['world']) {
  const bed = object.mesh(
    geometry.plane(200, 200),
    material.meshStandard({ color: 0x8a7a5c, roughness: 1 }),
  )
  bed.rotation.x = -HALF_PI
  bed.position.y = -DEPTH
  const stone = material.meshStandard({ color: 0x77736a, roughness: 0.9 })
  for (const { x, z, radius } of stones()) {
    const mesh = object.mesh(geometry.sphere(radius, 24, 16), stone)
    mesh.position.set(x, -DEPTH, z)
    world.scene.add(mesh)
  }
  const post = object.mesh(
    geometry.box(0.3, 2.4, 0.3),
    material.meshStandard({ color: 0xa03020, roughness: 0.6 }),
  )
  post.position.set(0.3, -DEPTH + 1.2, 0.2)
  post.castShadow = true
  world.scene.add(bed, post)
  return post
}

/** The pool on a canvas of `size`: its world, once `ready`, and `show`, which puts the water of a case in it, worn with `paint` and
 *  carried by `waves`. */
export function openPool(size: Size, settings: WorldSettings = {}) {
  const { world, canvas, close } = proofWorld(
    {
      temporalAntialiasing: true,
      quality: { preset: 'max' },
      fixedTimeStep: 1000 / 60,
      ...settings,
    },
    size,
  )
  const aspect = size[0] / size[1],
    waves = lakeWaves()
  const paint = waterMaterial([0.004, 0.002, 0.001], 1.33, 0.0005)
  let shown: ReturnType<typeof sheet> | undefined
  const sheet = (name: Case, worn: Material, carried: WaterSurface | null) => {
    const side = sideOf(name === 'out' ? CASES.whole : CASES[name], aspect),
      cuts = Math.min(MOST_CUTS, Math.ceil(side * CUTS)),
      mesh = object.mesh(geometry.plane(side, side, cuts, cuts), worn)
    mesh.rotation.x = -HALF_PI
    if (name === 'out') mesh.position.z = BEHIND
    if (carried) mesh.waves = carried
    return mesh
  }
  const ready = world.ready.then(() => {
    world.exposure = 1
    world.thinWater = DRAWING
    world.camera.fov = FIELD
    world.scene.sky = {
      sun: false,
      atmosphere: true,
      clouds: false,
      heightFog: false,
      skyLight: true,
    }
    world.scene.add(light.directional({ intensity: 3, position: [4, 9, 3], castShadow: true }))
    return furnish(world)
  })
  let left: typeof shown
  const show = (name: Case, worn: Material = paint, carried: WaterSurface | null = waves) => {
    left = shown
    if (left) world.scene.remove(left)
    shown = name === 'none' ? undefined : sheet(name, worn, carried)
    if (shown) world.scene.add(shown)
  }
  /** Whether the image draws the water last shown and no more the one before: a sheet lands images after it joins the scene, more of them
   *  on a busy machine, and the one it takes the place of may be drawn till then. */
  const landed = () =>
    (!shown || !!drawnFromIn(world, shown)) && !(left && drawnFromIn(world, left))
  return { world, canvas, waves, ready, show, landed, close }
}
type Pool = ReturnType<typeof openPool>

/** One timed image: the time its submissions cover, each pass's own share of it by label, each pass's whole span, NaN where it was not read. A pass the device
 *  runs beside one submitted before it has no share of its own: its span alone tells it ran. */
export interface TimedImage {
  imageMs: number
  passes: Record<string, number>
  spans: Record<string, number>
}

/** Draws `count` images of the pool and answers those the GPU timed. The waves move at each: none is held. */
export async function timedImages(pool: Pool, count: number) {
  const { world, waves } = pool,
    device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined),
    from = Number(lastFrameOf(world)?.frame ?? 0),
    images: TimedImage[] = []
  let last = from
  for (let k = 0; k < count; k++) {
    waves.setTime(waves.time + 1 / 60)
    const metrics = await settleBy(device, () => (world.render(), lastFrameOf(world)), 0)
    await device()?.queue.onSubmittedWorkDone()
    const sample = metrics?.gpuPassMs
    if (!sample || sample.frame <= last || typeof metrics.gpuFrameMs !== 'number') continue
    last = sample.frame
    const image: TimedImage = { imageMs: metrics.gpuFrameMs, passes: {}, spans: {} }
    for (const { name, ownMs = 0, gpuMs, reason } of sample.passes) {
      // A pass whose time could not be read is no pass of 0 ms: NaN. A card may never tell the time of a pass that draws nothing; the
      // others of its image stand.
      const unread = reason === 'invalid-timestamps' ? Number.NaN : 0
      image.passes[name] = (image.passes[name] ?? 0) + ownMs + unread
      image.spans[name] = (image.spans[name] ?? 0) + (gpuMs ?? 0) + unread
    }
    images.push(image)
  }
  return images
}

/** Draws the pool until the water last shown is the one drawn, with every page of it; with `pass`, until an image runs it too, its
 *  programs compiled. */
export async function landing(pool: Pool, pass?: string) {
  for (let wait = 0; wait < 1200; wait++) {
    const images = await timedImages(pool, 4)
    if (pool.landed() && (!pass || images.some(({ passes }) => pass in passes)))
      return pool.world.awaitPages()
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`the water shown never landed${pass ? `, or ${pass} never ran` : ''}`)
}

/** Draws `world` from `look` until its image is held: the light's probes of a wide view on a busy card close in more images
 *  than a proof waits (`frame`). */
export async function rested(
  world: Pool['world'],
  look: Parameters<typeof frame>[1] = LOOK,
  waits = 8,
) {
  for (let wait = 1; ; wait++)
    try {
      return await frame(world, look)
    } catch (error) {
      if (wait === waits || !String(error).includes('never held')) throw error
      console.log(`wait ${wait}: ${String(error)}`)
    }
}

interface CostOptions {
  size: Size
  rounds: number
  warmup: number
  images: number
}

/** The images of every case, round after round, the cases in turn so that a drift of the machine's clock falls on all of them. */
export async function run({ size, rounds, warmup, images }: CostOptions) {
  const watch = watchDevices(() => false),
    pool = openPool(size)
  try {
    await pool.ready
    await rested(pool.world)
    const time = await pool.world.diagnostic.time.open({ every: 1, drawStill: true })
    const taken: { round: number; name: Case; images: TimedImage[] }[] = []
    pool.show('whole')
    await landing(pool, WATER_CAUSTICS_PASS)
    for (let round = 0; round < rounds; round++)
      for (const name of Object.keys(CASES) as Case[]) {
        pool.show(name)
        await landing(pool)
        await timedImages(pool, warmup)
        taken.push({ round, name, images: await timedImages(pool, images) })
      }
    const drawn = [lastFrameOf(pool.world)?.renderWidth, lastFrameOf(pool.world)?.renderHeight]
    time.close()
    return { taken, drawn, errors: watch.take().errors }
  } finally {
    pool.close()
  }
}

/** The share of the view the water of each case draws, the post out of it: its sheet a flat red, still, over the bed. */
export async function coverage() {
  const watch = watchDevices(() => false),
    size = COVERAGE_SIZE,
    pool = openPool(size, { temporalAntialiasing: false })
  ;(pool.canvas as unknown as { readable: boolean }).readable = true
  try {
    const post = await pool.ready
    pool.world.scene.remove(post)
    flatImage(pool.world)
    const red = material.meshBasic({ color: [1, 0, 0] }),
      shares = {} as Record<Case, number>
    for (const name of Object.keys(CASES) as Case[]) {
      pool.show(name, red, null)
      const image = await frame(pool.world, LOOK)
      await settled(pool.world, (await readySessionOf(pool.world)).gpuDevice!, image, LOOK)
      const pixels = await canvasImage(pool.world)
      let drawn = 0
      for (let i = 0; i < pixels.length; i += 4)
        drawn += Number(pixels[i]! > 250 && pixels[i + 1]! < 5 && pixels[i + 2]! < 5)
      shares[name] = drawn / (size[0] * size[1])
    }
    return { shares, errors: watch.take().errors }
  } finally {
    pool.close()
  }
}
