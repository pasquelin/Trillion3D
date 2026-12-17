// Page of the grass-wake proof (`wake.gpu.ts`): a meadow of blades on a flat terrain under a sun,
// seen from the side and a little above, still air, the world on a fixed time step so its clock is
// the proof's, never the wall's. A node the page moves (`meadow.addPusher`) walks 4 m through the
// grass in a straight line at a walker's pace, on the world's clock (`world.beforeFrame`), then is
// taken away; the image is read at rest before the walk, and at set seconds after the walker
// crossed the middle of the band the proof reads. Everything through the public SDK, but the
// session's capture and flush the proofs read images by.
import { clamp } from '../../../packages/math/src/scalar/reals.ts'
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import {
  BLADE_SHADOW_COUNTERS,
  BLADE_SHADOW_WORD,
  bladeShadowCastOf,
  bladeShadowCasts,
  bladeShadowDemandOf,
  bladeShadowKeys,
} from '../../../packages/sdk-browser/src/modules/terrain/kit.fixture.ts'
import { readWords } from '../../kit/device/computeReadback.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { measurementSdk } from '../../kit/device/renderHarness.ts'
import { HELD_LIGHT, changed, type Look, type World } from '../world/appendProof.ts'
import { proofWorld } from '../world/proofWorld.ts'

/** The canvas, CSS pixels, one image pixel each: Dawn's page browser draws every canvas at its
 *  window's size (`tests/kit/device/onDawn.ts`), so the one asked is that one. The image's size is
 *  read from the world's canvas all the same, and checked against each capture (`shot`). */
export const SIZE = { width: 800, height: 600 } as const
/** The world's step, ms: a sixtieth of a second a frame, whatever the wall clock. */
const STEP_MS = 1000 / 60

/** The terrain: one component of 64 quads of half a metre, 32 m a side from the origin, flat. */
const GRAIN = 64
const QUAD = 0.5
const SAMPLES = GRAIN + 1
/** The middle of the meadow, where the walk and the eye are. */
const MIDDLE = 16

/** The walker: a sphere of `RADIUS` metres about a node `LIFT` m over the ground, walking along +x
 *  at `SPEED` m/s from `START` over `LENGTH` m, at z = `MIDDLE`. */
export const WALK = { start: 13.8, length: 4, speed: 1.4, radius: 0.35, lift: 0.2 } as const
/** A strip of the meadow along the path's line (z = `MIDDLE`): its centre along x, its length
 *  along x, its half-width along z and its height above the ground, metres. */
type Strip = {
  readonly centre: number
  readonly length: number
  readonly half: number
  readonly height: number
}

/** The band the proof reads: `BAND.length` m of the path centred `BAND.centre`, `BAND.half` m
 *  either side of its line, from the ground to `BAND.height` — the blades the walker crossed within
 *  `BAND.length / 2 / WALK.speed` s of the instant it crossed the centre. The walker's sphere has
 *  left it 0.5 s after it crossed the centre (`0.5 · 1.4 − 0.35 = 0.35 m` past it, the band's edge
 *  at 0.4 m). */
export const BAND: Strip = { centre: 16.8, length: 0.8, half: 0.2, height: 0.3 }
/** The witness: the same strip of grass at the same depth, 1 m before the walk starts, its far
 *  edge 0.65 m from the walker's first footprint: grass the walk never touches. */
export const WITNESS: Strip = { ...BAND, centre: 12.4 }

/** The seconds after the walker crossed the band's centre at which an image is read. */
export const AFTER = [0.5, 2, 3.5, 5, 7] as const

/** The eye: 4.5 m before the path and 1.8 m above it, looking at the ground between the witness
 *  and the band — some 22° down, the path crossing the image from left to right. */
const LOOK: Look = { eye: [14.6, 1.8, MIDDLE - 4.5], at: [14.6, 0, MIDDLE] }

/** A box of the image, pixels, rows counted from the bottom as the capture gives them: columns
 *  `x0` to `x1` and rows `y0` to `y1`, ends excluded. */
export type Box = { x0: number; x1: number; y0: number; y1: number }

/** What the blades' shadows of one variety counted at an image (`BLADE_SHADOW_WORD`): the pages
 *  listed in the moving pose, those the room refused, and the cells and items the moving ones
 *  asked, their one word read as its two fields (`demand`, `bladeShadowDemandOf`). */
export type ShadowCounts = Record<Exclude<keyof typeof BLADE_SHADOW_WORD, 'demand'>, number> & {
  demand: { cells: number; items: number }
}

/** The shadows' resolution bias at an image, in levels: the page pool's (`pool`, the pressure the
 *  pool's feedback raises, `PagedShadowCacheManager.pressureBias`) and the memory grant's
 *  (`memory`, the halvings of a pool made smaller than asked). Either one moves every map's level,
 *  so the pages the blades and their wake are drawn in: the proof reads its images at one bias. */
export type ShadowBias = { pool: number; memory: number }

/** One image read: the world's seconds after the walker crossed the band's centre (negative: the
 *  rest image, before the walk), its pixels, RGBA, bottom row first, what each variety's
 *  shadows counted at it and the shadows' resolution bias it was drawn at. */
export type Shot = {
  after: number
  pixels: Uint8Array
  shadows: ShadowCounts[]
  bias: ShadowBias
}

export type WakeReading = {
  size: { width: number; height: number }
  /** The image at rest, then one a second of `AFTER`. */
  rest: Shot
  shots: Shot[]
  band: Box
  witness: Box
  /** The variety's wake as the engine grows it by default (`terrain.grassBladeDefaults`). */
  trample: { hold: number; duration: number; depth: number }
  /** The world's seconds the walk began and ended at, and the walker crossed the band's centre. */
  walk: { from: number; to: number; crossed: number }
  /** Frames the walk and the reads drew. */
  frames: number
}

/** The box of the image a strip of `strip` covers: the bounds of its eight corners — its length
 *  along x, its width along z, from the ground to its height — projected through `world`'s camera. */
function boxOf(world: World, strip: Strip, width: number, height: number): Box {
  const camera = world.camera
  camera.updateMatrixWorld(true)
  const view = camera.matrixWorldInverse
  // `fov` in degrees, as `perspectiveSlope` reads it.
  const slope = perspectiveSlope(camera.fov, camera.zoom)
  const aspect = width / height
  const point = camera.position.clone()
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const dx of [-strip.length / 2, strip.length / 2])
    for (const dz of [-strip.half, strip.half])
      for (const y of [0, strip.height]) {
        point.set(strip.centre + dx, y, MIDDLE + dz).applyMatrix4(view)
        const depth = -point.z
        const px = ((point.x / (depth * slope * aspect) + 1) / 2) * width
        const py = ((point.y / (depth * slope) + 1) / 2) * height
        ;[x0, x1, y0, y1] = [Math.min(x0, px), Math.max(x1, px), Math.min(y0, py), Math.max(y1, py)]
      }
  const pixel = (v: number, most: number) => clamp(Math.round(v), 0, most)
  return {
    x0: pixel(x0, width),
    x1: pixel(x1, width),
    y0: pixel(y0, height),
    y1: pixel(y1, height),
  }
}

/** The shadows' casts counted before the frame drawn last (`bladeShadowCasts`): a variety's
 *  counters stamped past it were written at that frame. */
let castsBefore = 0

/** One frame lived and drawn, its work landed before the next: no frame drawn while a pipeline
 *  compiles (`compiledFrame`), so each one steps the world by `STEP_MS`. */
async function drawn(world: World) {
  await compiledFrame(sessionOf(world).gpuDevice)
  castsBefore = bladeShadowCasts()
  world.render()
  await sessionOf(world).engine.flush({ image: false })
}

/** The engine's runtime of the world the page opens (`keepWorldRuntime`): what the shadows'
 *  counters are read back from. */
const runtime = keepWorldRuntime()

/** What each variety's shadows counted at the image drawn last (`drawn`), its counters copied
 *  back (`readWords`) once the image landed where that image's pass wrote them (`castAt`); none
 *  counted where the pass did not run for it at that image — its counters then hold an older
 *  image's. Their lists are found, never asked, so the read keeps none alive. */
async function shadowCounts(): Promise<ShadowCounts[]> {
  const rt = runtime(),
    device = rt?.gpu.device
  if (!rt || !device) throw new Error('the world opened no runtime to read the shadows from')
  const counts: ShadowCounts[] = []
  for (const key of bladeShadowKeys(rt.gpu)) {
    const cast = bladeShadowCastOf(rt.gpu, key)
    const words =
      cast && cast.castAt > castsBefore
        ? await readWords(device, cast.counters, 4 * BLADE_SHADOW_COUNTERS)
        : new Uint32Array(BLADE_SHADOW_COUNTERS)
    const named = Object.entries(BLADE_SHADOW_WORD).map(([name, at]) => [name, words[at]!])
    const [cells, items] = bladeShadowDemandOf(words[BLADE_SHADOW_WORD.demand]!)
    counts.push({ ...Object.fromEntries(named), demand: { cells, items } } as ShadowCounts)
  }
  return counts
}

/** The shadows' resolution bias the image drawn last was drawn at (`ShadowBias`). */
function shadowBias(): ShadowBias {
  const lights = runtime()?.lights
  return {
    pool: lights?.pagedShadow?.state.cache.pressureBias ?? NaN,
    memory: lights?.memory.bias ?? NaN,
  }
}

/** The image `world` shows, bottom row first: refused unless it is the canvas's size, the one its
 *  boxes are read at; what its shadows counted, and the bias they were drawn at. */
async function shot(world: World, after: number): Promise<Shot> {
  const bias = shadowBias()
  const pixels = Uint8Array.from(new Uint8Array(await sessionOf(world).capture())),
    { width, height } = world.canvas
  if (pixels.length !== width * height * 4)
    throw new Error(`a capture of ${pixels.length} bytes for a canvas of ${width}×${height}`)
  return { after, pixels, shadows: await shadowCounts(), bias }
}

/** The most frames the walk and its reads may take: 9.2 s of the world's at 60 a second, and room. */
const MOST_FRAMES = 900

/**
 * The meadow at rest, then walked through: the images at rest and at each of `AFTER`, the boxes of
 * the band and of the witness, and the world's seconds of the walk.
 */
export async function run(): Promise<WakeReading> {
  const sdk = await measurementSdk()
  const { world, close } = proofWorld(
    // Still air: the blades stand still but for the walker. The light held as the shadow proofs
    // hold it — no exposure that adapts over the seconds read, frozen sequences —, and the
    // shadows' resolution with it: the pool's dynamic resolution off
    // (`shadowDynamicResolutionMaxPagePoolLoadFactor` 0). On, the bias the pool's feedback raises
    // as the first frames fill it rests where the feedbacks that landed in time left it — read
    // back a few frames late, as many as the wall clock and the machine's load make them — and
    // stays there: one run's maps a level coarser than another's, the push moving no page of the
    // levels the receivers then read, its wake drawn without the blades' shadows laid with it.
    {
      ...HELD_LIGHT,
      fixedTimeStep: STEP_MS,
      windSpeed: 0,
      shadowDynamicResolutionMaxPagePoolLoadFactor: 0,
    },
    [SIZE.width, SIZE.height],
  )
  try {
    await world.ready
    world.exposure = 1
    world.scene.background = sdk.math.color('#9cc3d9')
    const sun = sdk.light.directional({ intensity: 3, color: '#fff4e2', castShadow: true })
    // The sun high on the right, a little behind the meadow: the blades lit from the side.
    sun.position.set(MIDDLE + 20, 30, MIDDLE + 10)
    world.scene.add(sun, sdk.light.ambient({ intensity: 0.6 }))
    const land = await sdk.terrain.create(world, {
      components: [1, 1],
      grain: GRAIN,
      quad: QUAD,
      collision: false,
      material: sdk.material.meshStandard({ color: '#6b5a45', roughness: 0.95 }),
      layers: [{ name: 'grass', mask: true }],
    })
    land.writeWeights(
      0,
      { x: 0, z: 0, width: SAMPLES, depth: SAMPLES },
      new Array(SAMPLES * SAMPLES).fill(1),
    )
    // A meadow of blades at their defaults — their wake `trampleHold`, `trampleDuration`,
    // `trampleDepth` among them —, 80 to a square metre.
    const meadow = await sdk.terrain.grass(world, land, {
      layer: 'grass',
      varieties: [{ blades: {}, density: 8000 }],
    })
    const defaults = sdk.terrain.grassBladeDefaults.blades
    const trample = {
      hold: defaults.trampleHold,
      duration: defaults.trampleDuration,
      depth: defaults.trampleDepth,
    }
    // At rest: held, its pages, its blades' family and pipelines landed, the image stable.
    await changed(world, '', LOOK)
    // One frame more, at rest: the image read and the shadows' counts of the same frame (`drawn`).
    await drawn(world)
    const { width, height } = world.canvas
    const rest = await shot(world, -1)
    const band = boxOf(world, BAND, width, height)
    const witness = boxOf(world, WITNESS, width, height)

    // The walker, a node of no shape: what it does to the grass alone is drawn.
    const walker = sdk.object.group()
    walker.position.set(WALK.start, WALK.lift, MIDDLE)
    world.scene.add(walker)
    const walk = { from: NaN, to: NaN, crossed: NaN }
    const seconds = WALK.length / WALK.speed
    let walking = true
    world.beforeFrame(({ time }) => {
      if (!walking) return
      if (Number.isNaN(walk.from)) {
        walk.from = time
        walk.to = time + seconds
        walk.crossed = time + (BAND.centre - WALK.start) / WALK.speed
        meadow.addPusher(walker, { radius: WALK.radius })
      }
      const along = time - walk.from
      if (along > seconds) {
        // The walk's end: the walker leaves, its wake left to stand back up.
        meadow.removePusher(walker)
        walking = false
        return
      }
      walker.position.x = WALK.start + WALK.speed * along
    })
    const shots: Shot[] = []
    let frames = 0
    for (; frames < MOST_FRAMES && shots.length < AFTER.length; frames++) {
      await drawn(world)
      if (Number.isNaN(walk.crossed)) continue
      // The world's seconds at the frame just drawn: its first frame at or past a read is read.
      const after = world.clock.time - walk.crossed
      if (after >= AFTER[shots.length]!) shots.push(await shot(world, after))
    }
    if (shots.length < AFTER.length)
      throw new Error(
        `${shots.length} of ${AFTER.length} images read in ${frames} frames: the world's clock ` +
          `stood at ${world.clock.time} s (last frame ${lastFrameOf(world) ? 'drawn' : 'none'})`,
      )
    return { size: { width, height }, rest, shots, band, witness, trample, walk, frames }
  } finally {
    close()
    runtime.release()
  }
}
