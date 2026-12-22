// Page of the caustics' proof (`caustics.gpu.ts`): worlds opened by `createWorld` on Dawn, seen straight down over a pale
// floor under two metres of clear water, a sun alone lighting them and a beam above the water. Each image is one instant of
// the waves, the caustics on or off: what the pattern does is read against the image without it. `cost` times the same
// view at a large display's size, the waves moving at each image.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { WaterSurface } from '../../../packages/sdk-core/src/fluids/waterSurface.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { Material } from '../../../packages/sdk-core/src/world/material/material.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { WATER_CAUSTICS_PASS } from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { changed, flatWorld, imageOf, type World } from '../world/appendProof.ts'
import { settleBy } from '../world/proofWorld.ts'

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

/** The image of the pool at one instant of its waves. */
async function drawn(height: number, advance: number, caustics: boolean) {
  const { world, canvas, ready } = flatWorld('#000000')
  try {
    await ready
    fill(world, poolWaves(height, advance), caustics)
    world.camera.up.set(0, 0, -1)
    await changed(world, '', LOOK)
    return await imageOf(world)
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
  const instants = []
  for (const advance of INSTANTS)
    instants.push({ without: await drawn(1, advance, false), laid: await drawn(1, advance, true) })
  const flatWater = { without: await drawn(0, 0, false), laid: await drawn(0, 0, true) }
  return { instants, flatWater, errors: watch.take().errors }
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? null

/** The median GPU milliseconds of the caustics' passes and of the whole image over `frames` images at 4112 × 2288. */
async function timed(caustics: boolean, frames: number) {
  const { world, canvas, ready } = flatWorld('#000000', {}, [4112, 2288])
  try {
    await ready
    const waves = poolWaves(1, 0)
    fill(world, waves, caustics)
    world.camera.up.set(0, 0, -1)
    await changed(world, '', LOOK)
    const pass: number[] = [],
      image: number[] = []
    let last = -1
    for (let k = 0; k < frames; k++) {
      for (let w = 0; w < waves.waveModel.count; w++) waves.waveModel.phase[w]! += 0.05
      world.camera.position.x = (k & 1) * 1e-4
      const metrics = await settleBy(
        () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined),
        () => (world.render(), lastFrameOf(world)),
        0,
      )
      const sample = metrics?.gpuPassMs
      if (!sample || sample.frame === last || k < 20) continue
      last = sample.frame
      const own = sample.passes.filter((p) => p.name.startsWith(WATER_CAUSTICS_PASS))
      if (own.length) pass.push(own.reduce((sum, p) => sum + (p.gpuMs ?? 0), 0))
      if (typeof metrics.gpuFrameMs === 'number') image.push(metrics.gpuFrameMs)
    }
    return { samples: image.length, passMs: median(pass), imageMs: median(image) }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The view timed without the caustics and with them, twice in turn. */
export async function cost() {
  const rounds = []
  for (let round = 0; round < 2; round++)
    for (const caustics of [false, true]) rounds.push({ caustics, ...(await timed(caustics, 160)) })
  return { rounds }
}
