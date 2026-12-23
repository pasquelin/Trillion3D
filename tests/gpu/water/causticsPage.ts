// Page of the caustics' proof (`caustics.gpu.ts`): worlds opened by `createWorld` on Dawn, seen straight down over a pale
// floor under two metres of clear water, a sun alone lighting them and a beam above the water. Each image is one instant of
// the waves, the caustics on or off: what the pattern does is read against the image without it. The quality is pinned: under
// `'auto'` a busy machine is measured slow and draws no shadow, thus no caustics, which live in the sun's mask. Each image
// says its shadows' level, how many images projected the shadows and how many windows of the pattern were drawn. `cost` times the same view at a
// large display's size, the waves moving at each image, the caustics turned on and off in one world.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { WaterSurface } from '../../../packages/sdk-core/src/fluids/waterSurface.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { Material } from '../../../packages/sdk-core/src/world/material/material.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import {
  PAGED_SHADOW_PROJECTION_PASS,
  WATER_CAUSTICS_LEVELS_PASS,
  WATER_CAUSTICS_PASS,
  WATER_CAUSTICS_REACH_PASS,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import {
  lastFrameOf,
  readySessionOf,
  sessionOf,
} from '../../../packages/sdk-browser/src/session/world/session.ts'
import { recordPassLabels } from '../../kit/device/deviceProof.ts'
import { onGrantedDevices } from '../../kit/device/grantedDevices.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { flatWorld, HELD_LIGHT, imageOf, settled, type World } from '../world/appendProof.ts'
import { settleBy, type WorldSettings } from '../world/proofWorld.ts'
import type { Shot } from './causticsReading.ts'

const LOOK = { eye: [0, 7, 0], at: [0, 0, 0] }
const WATER_DEPTH = 2
/** The water's cuts: ten centimetres, eight to the shortest wave, so the shadow seen through it bends and does not break. */
const WATER_CUTS = 240

/** Waves of a pool, `height` times their own, each phase moved by `advance` radians. */
export const poolWaves = (height: number, advance: number) => {
  const wave = (angle: number, wavelength: number, amplitude: number) => ({
    direction: [Math.cos(angle), Math.sin(angle)] as [number, number],
    wavelength,
    amplitude: amplitude * height,
    steepness: 0.3,
    phase: angle * 7 + advance,
  })
  return new WaterSurface({
    level: 0,
    waves: [
      wave(0.3, 2.3, 0.02),
      wave(1.4, 1.7, 0.014),
      wave(2.6, 1.1, 0.008),
      wave(4.1, 0.83, 0.005),
    ],
  })
}

/** Water that takes nothing of the light: what the image shows of the floor is the floor's. */
function clearWater() {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0, 0, 0))
  g.output('opacity', g.constant(0))
  g.output('scatteringCoefficients', g.constant(0, 0, 0))
  g.output('absorptionCoefficients', g.constant(0, 0, 0))
  g.output('roughness', g.constant(0.1))
  return material.meshStandard({ graph: g })
}

function flat(side: number, y: number, paint: Material, cuts = 1) {
  const mesh = object.mesh(geometry.plane(side, side, cuts, cuts), paint)
  mesh.rotation.x = -HALF_PI
  mesh.position.y = y
  return mesh
}

/** What the water draws of the light: the pattern on the floor, and the fine ripples of its surface, by their default but
 *  their slope — a calm water's pattern then as strong as the waves'. */
const drawing = (caustics: boolean, ripples: boolean) =>
  ({
    thinWaterReflection: 'disabled',
    thinWaterCaustics: caustics,
    thinWaterRipples: ripples,
    thinWaterRipplesStrength: 0.12,
  }) as const

/** The pool in `world`: its floor, its water carried by `waves`, the sun, and a beam above the water. */
function fill(world: World, waves: WaterSurface, caustics: boolean, ripples = false) {
  world.thinWater = drawing(caustics, ripples)
  world.scene.add(light.directional({ intensity: 0.3, position: [2, 8, 1], castShadow: true }))
  world.scene.add(flat(30, -WATER_DEPTH, material.meshStandard({ color: 0xc8c8c8, roughness: 1 })))
  const water = flat(24, 0, clearWater(), WATER_CUTS)
  water.waves = waves
  world.scene.add(water)
  const beam = object.mesh(geometry.box(1.2, 0.2, 5), material.meshStandard({ color: 0x202020 }))
  beam.position.set(2.2, 0.6, 0)
  beam.castShadow = true
  world.scene.add(beam)
}

/** The shadows on whatever the machine's load, and every noise of the image held, so that two worlds draw one image. */
const PINNED: WorldSettings = { ...HELD_LIGHT, quality: { preset: 'max' } }

/** The passes every device encodes from its grant on. */
const recorded: ReturnType<typeof recordPassLabels>[] = []

/** The images that projected the sun's shadows, and the windows of the pattern's map drawn, so far. */
function passCounts() {
  let projected = 0,
    laid = 0
  for (const { counts } of recorded) {
    projected += counts.get(`compute ${PAGED_SHADOW_PROJECTION_PASS}`) ?? 0
    laid += counts.get(`render ${WATER_CAUSTICS_PASS}`) ?? 0
  }
  return { projected, laid }
}

/** The image of the pool at one instant of its waves, and what drew it. */
const drawn = (height: number, advance: number, caustics: boolean) =>
  shot(poolWaves(height, advance), caustics, false)

/** The same of a calm water, no wave but its fine ripples, `time` seconds after it was set. */
const rippled = (time: number, caustics: boolean, ripples = true) =>
  shot(new WaterSurface({ level: 0, waves: [] }).setTime(time), caustics, ripples)

async function shot(waves: WaterSurface, caustics: boolean, ripples: boolean): Promise<Shot> {
  const { world, canvas, ready } = flatWorld('#000000', PINNED)
  const before = passCounts()
  try {
    await ready
    fill(world, waves, caustics, ripples)
    world.camera.up.set(0, 0, -1)
    // The world opens its session for what it was just given.
    await settled(world, (await readySessionOf(world)).gpuDevice!, '', LOOK)
    const image = await imageOf(world),
      after = passCounts()
    return {
      image,
      shadows: world.quality.get('shadows'),
      projected: after.projected - before.projected,
      laid: after.laid - before.laid,
    }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The instants of the waves the pattern is read at, in radians of phase. */
const INSTANTS = [0, 0.8, 1.6]
/** The seconds of a calm water's ripples it is read at. */
const RIPPLE_TIMES = [0, 3, 6]

/** The images the proof reads: of each instant and of a flat surface, without the caustics and with them. */
export async function run() {
  const watch = watchDevices(() => false)
  onGrantedDevices((device) => void recorded.push(recordPassLabels(device)))
  const instants = []
  for (const advance of INSTANTS)
    instants.push({ without: await drawn(1, advance, false), laid: await drawn(1, advance, true) })
  const flatWater = { without: await drawn(0, 0, false), laid: await drawn(0, 0, true) }
  const ripples = []
  for (const time of RIPPLE_TIMES)
    ripples.push({ without: await rippled(time, false), laid: await rippled(time, true) })
  // Without them a calm water is flat glass, whatever its time.
  const calm = await rippled(3, true, false)
  return { instants, flatWater, ripples, calm, errors: watch.take().errors }
}

/** Rounds of the timing, in each the water alone, with the caustics, then with the ripples too: the images drawn before a round is read, then those read. */
const ROUNDS = 3
const ROUND_WARMUP = 10
const ROUND_IMAGES = 40
/** The caustics' passes, each timed apart. */
const PASSES = {
  reach: WATER_CAUSTICS_REACH_PASS,
  draw: WATER_CAUSTICS_PASS,
  levels: WATER_CAUSTICS_LEVELS_PASS,
}

/** What each of the caustics' passes took at each image of a round, milliseconds from its beginning to its end. A pass's
 *  share of the image (`passMs`) leaves out what a pass submitted before it covers: it reads 0 for one the device runs
 *  whole beside another, as for one that ran nothing. Its span tells the two apart. */
type Spans = Record<keyof typeof PASSES, number[]>
function readSpans(passes: readonly { name: string; gpuMs: number | null }[], spans: Spans) {
  for (const [name, label] of Object.entries(PASSES)) {
    const own = passes.filter((pass) => pass.name === label)
    if (own.length)
      spans[name as keyof Spans].push(own.reduce((sum, { gpuMs }) => sum + (gpuMs ?? 0), 0))
  }
}
const median = (times: number[]) => times.sort((a, b) => a - b)[times.length >> 1] ?? null

/** The median milliseconds of each pass of a round, by its label. */
type Times = Record<string, number>

/** What each pass takes more in the rounds `on` than in those `off`, the mean of their medians, where it is past a hundredth of a millisecond. */
function movedPasses(off: readonly Times[], on: readonly Times[]) {
  const mean = (rounds: readonly Times[], label: string) =>
    rounds.reduce((sum, times) => sum + (times[label] ?? 0), 0) / rounds.length
  const labels = new Set([...off, ...on].flatMap((times) => Object.keys(times)))
  return Object.fromEntries(
    [...labels]
      .map((label) => [label, mean(on, label) - mean(off, label)] as const)
      .filter(([, more]) => Math.abs(more) > 0.01)
      .sort(([, a], [, b]) => b - a),
  )
}

/** The median GPU milliseconds of each of the caustics' passes and of the whole image, off, on and with the ripples in turn, at 4112 × 2288.
 *  A time comes back images after the one it measures: each is waited for before the next image, and the engine's own
 *  reader joins it to its image. The pattern is read in the sun's pass: `moved` says what every pass of the image, that one
 *  among them, takes more with it than without, `heaviest` where the image's time goes without it, `rippled` what each takes more with the ripples too. One world, no image read back. */
export async function cost() {
  const { world, canvas, ready } = flatWorld('#000000', PINNED, [4112, 2288])
  const began = performance.now()
  try {
    await ready
    const waves = poolWaves(1, 0)
    fill(world, waves, true)
    world.camera.up.set(0, 0, -1)
    world.camera.position.set(LOOK.eye[0]!, LOOK.eye[1]!, LOOK.eye[2]!)
    world.camera.lookAt(LOOK.at[0]!, LOOK.at[1]!, LOOK.at[2]!)
    const time = await world.diagnostic.time.open({ every: 1 })
    const device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
    /** `count` images, the waves moved on at each, then what they took; none is drawn while a program compiles. */
    const timed = async (count: number, spans?: Spans) => {
      for (let k = 0; k < count; k++) {
        const { phase, count: moving } = waves.waveModel
        for (let w = 0; w < moving; w++) phase[w]! += 0.05
        waves.time += 1 / 60
        const metrics = await settleBy(device, () => (world.render(), lastFrameOf(world)), 0)
        if (spans && metrics?.gpuPassMs) readSpans(metrics.gpuPassMs.passes, spans)
        await time.flush()
      }
      return time.read()!
    }
    await timed(60)
    const heaviest = (passes: Times) =>
      Object.fromEntries(
        Object.entries(passes)
          .sort(([, a], [, b]) => b - a)
          .slice(0, 10),
      )
    const rounds = [],
      taken = { off: [] as Times[], on: [] as Times[], rippled: [] as Times[] }
    for (let round = 0; round < 3 * ROUNDS; round++) {
      const kind = (['off', 'on', 'rippled'] as const)[round % 3]!,
        caustics = kind !== 'off'
      world.thinWater = drawing(caustics, kind === 'rippled')
      const spans: Spans = { reach: [], draw: [], levels: [] }
      await timed(ROUND_WARMUP)
      const { gpu, quantumNs } = await timed(ROUND_IMAGES, spans)
      const passes: Times = {}
      for (const stage of Object.values(gpu.stages))
        for (const [label, { p50 }] of Object.entries(stage.passes)) passes[label] = p50
      taken[kind].push(passes)
      const passMs = Object.fromEntries(
        Object.entries(PASSES).map(([name, label]) => [name, passes[label] ?? null]),
      ) as Record<keyof typeof PASSES, number | null>
      rounds.push({
        kind,
        caustics,
        sampled: gpu.sampledFrames,
        dropped: gpu.droppedSamples,
        quantumNs,
        passMs,
        spanMs: Object.fromEntries(
          Object.entries(spans).map(([name, times]) => [name, median(times)]),
        ) as Record<keyof typeof PASSES, number | null>,
        totalMs: Object.values(passMs).reduce<number>((sum, ms) => sum + (ms ?? 0), 0),
        imageMs: gpu.frame?.p50 ?? null,
      })
    }
    time.close()
    return {
      rounds,
      moved: movedPasses(taken.off, taken.on),
      heaviest: heaviest(taken.off.at(-1)!),
      rippled: movedPasses(taken.on, taken.rippled),
      shadows: world.quality.get('shadows'),
      seconds: (performance.now() - began) / 1000,
    }
  } finally {
    world.dispose()
    canvas.remove()
  }
}
