// Page of the caustics' proof (`caustics.gpu.ts`): worlds opened by `createWorld` on Dawn, seen straight down over a pale
// floor under two metres of clear water, a sun alone lighting them and a beam above the water. Each image is one instant of
// the waves, the caustics on or off: what the pattern does is read against the image without it. The quality is pinned: under
// `'auto'` a busy machine is measured slow and draws no shadow, thus no caustics, which live in the sun's mask. Each image
// says its shadows' level and how many images projected the shadows and laid the pattern. `cost` times the same view at a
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
  WATER_CAUSTICS_PASS,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { recordPassLabels } from '../../kit/device/deviceProof.ts'
import { onGrantedDevices } from '../../kit/device/grantedDevices.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { changed, flatWorld, imageOf, type World } from '../world/appendProof.ts'
import { settleBy, type WorldSettings } from '../world/proofWorld.ts'
import type { Shot } from './causticsReading.ts'

const LOOK = { eye: [0, 7, 0], at: [0, 0, 0] }
const WATER_DEPTH = 2

/** Waves of a pool, `height` times their own, each phase moved by `advance` radians. */
const poolWaves = (height: number, advance: number) => {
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

/** The pool in `world`: its floor, its water carried by `waves`, the sun, and a beam above the water. */
function fill(world: World, waves: WaterSurface, caustics: boolean) {
  world.thinWater = { thinWaterReflection: 'disabled', thinWaterCaustics: caustics }
  world.scene.add(light.directional({ intensity: 0.3, position: [2, 8, 1], castShadow: true }))
  world.scene.add(flat(30, -WATER_DEPTH, material.meshStandard({ color: 0xc8c8c8, roughness: 1 })))
  const water = flat(24, 0, clearWater(), 96)
  water.waves = waves
  world.scene.add(water)
  const beam = object.mesh(geometry.box(1.2, 0.2, 5), material.meshStandard({ color: 0x202020 }))
  beam.position.set(2.2, 0.6, 0)
  beam.castShadow = true
  world.scene.add(beam)
}

const PINNED: WorldSettings = { quality: { preset: 'max' } }

/** The passes every device encodes from its grant on. */
const recorded: ReturnType<typeof recordPassLabels>[] = []

/** The images that projected the sun's shadows, and those that laid the pattern into them, so far. */
function passCounts() {
  let projected = 0,
    laid = 0
  for (const { counts } of recorded) {
    projected += counts.get(`compute ${PAGED_SHADOW_PROJECTION_PASS}`) ?? 0
    laid += counts.get(`compute ${WATER_CAUSTICS_PASS}`) ?? 0
  }
  return { projected, laid }
}

/** The image of the pool at one instant of its waves, and what drew it. */
async function drawn(height: number, advance: number, caustics: boolean): Promise<Shot> {
  const { world, canvas, ready } = flatWorld('#000000', PINNED)
  const before = passCounts()
  try {
    await ready
    fill(world, poolWaves(height, advance), caustics)
    world.camera.up.set(0, 0, -1)
    await changed(world, '', LOOK)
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

/** The images the proof reads: of each instant and of a flat surface, without the caustics and with them. */
export async function run() {
  const watch = watchDevices(() => false)
  onGrantedDevices((device) => void recorded.push(recordPassLabels(device)))
  const instants = []
  for (const advance of INSTANTS)
    instants.push({ without: await drawn(1, advance, false), laid: await drawn(1, advance, true) })
  const flatWater = { without: await drawn(0, 0, false), laid: await drawn(0, 0, true) }
  return { instants, flatWater, errors: watch.take().errors }
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? null

/** Rounds of the timing, the caustics off then on in each; the images of a round, the first of which are not read. */
const ROUNDS = 3
const ROUND_IMAGES = 50
const ROUND_WARMUP = 12

/** The median GPU milliseconds of the caustics' passes and of the whole image, off and on in turn, at 4112 × 2288. One
 *  world for all of it, and no image read back: opening one and reading its 37 MB again and again took the time. */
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
    // The session times each image's passes while a reader is open.
    const time = await world.diagnostic.time.open({ every: 1 })
    const device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
    /** The next image, its waves moved on; no frame is drawn while a program compiles. */
    const next = () => {
      const { phase, count } = waves.waveModel
      for (let w = 0; w < count; w++) phase[w]! += 0.05
      return settleBy(device, () => (world.render(), lastFrameOf(world)), 0)
    }
    for (let k = 0; k < 60; k++) await next()
    const rounds = []
    for (let round = 0; round < 2 * ROUNDS; round++) {
      const caustics = round % 2 === 1
      world.thinWater = { thinWaterReflection: 'disabled', thinWaterCaustics: caustics }
      const pass: number[] = [],
        image: number[] = []
      let last = -1
      for (let k = 0; k < ROUND_IMAGES; k++) {
        const metrics = await next(),
          sample = metrics?.gpuPassMs
        if (!sample || sample.frame === last || k < ROUND_WARMUP) continue
        last = sample.frame
        const own = sample.passes.filter((p) => p.name.startsWith(WATER_CAUSTICS_PASS))
        if (own.length) pass.push(own.reduce((sum, p) => sum + (p.gpuMs ?? 0), 0))
        if (typeof metrics.gpuFrameMs === 'number') image.push(metrics.gpuFrameMs)
      }
      rounds.push({
        caustics,
        samples: image.length,
        passMs: median(pass),
        imageMs: median(image),
      })
    }
    time.close()
    return {
      rounds,
      shadows: world.quality.get('shadows'),
      seconds: (performance.now() - began) / 1000,
    }
  } finally {
    world.dispose()
    canvas.remove()
  }
}
