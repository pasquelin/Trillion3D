// Page of the proof of water before the sky (`water-before-sky.gpu.ts`): an empty scene with a sky, then one water in it, under each
// air (`skyWaterCases.ts`), and the same water over a floor as the witness.
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { inTurn } from '../../kit/turns.ts'
import { flatWorld, imageOf, type World } from '../world/appendProof.ts'
import {
  AIRS,
  CANVAS,
  FAR_SUN,
  LAYER,
  LOOK,
  PALE,
  PATCHES,
  WALL,
  WATERS,
  apart,
  meanOf,
  sideOf,
} from './skyWaterCases.ts'
import { flat, waterMaterial } from './waterTargetSizePage.ts'

type Air = keyof typeof AIRS
type Water = (typeof WATERS)[number] | 'upright' | 'clearFogged' | 'unshafted'

/** Water that absorbs, under the layer of `skyWaterCases.ts` where `layered`. */
function absorbing(layered: boolean) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(...LAYER))
  g.output('opacity', g.constant(layered ? 0.5 : 0))
  g.output('scatteringCoefficients', g.constant(0.002, 0.004, 0.004))
  g.output('absorptionCoefficients', g.constant(0.01, 0.003, 0.002))
  g.output('roughness', g.constant(0.05))
  return material.meshStandard({ graph: g })
}

/** One view of an air's world: its water, and whether a floor stands under it. */
type Case = readonly [Water, boolean?]

/** What the view stands in the scene, taken out of it before the next one. */
function stand(world: World, air: Air, [water, floor]: Case) {
  const grey = () => material.meshBasic({ color: 0x808080 })
  const stood: ReturnType<typeof flat>[] = []
  if (floor) stood.push(flat(60, 60, [0, -1, 0], grey()))
  // An image with no opaque surface at all draws no cloud: one tile, beside the patches read.
  else if (air === 'clouds') stood.push(flat(1, 1, [-4, 1, 6], grey()))
  else if (air === 'farShafts') {
    const wall = flat(WALL.size, WALL.size, WALL.at, grey())
    wall.rotation.x = 0
    stood.push(wall)
  }
  const fogged = water === 'clearFogged',
    clear = water === 'clear' || water === 'upright' || fogged
  world.thinWater = {
    thinWaterReflection: clear ? 'disabled' : null,
    thinWaterUnderwaterFogWhenCameraIsAboveWater: fogged,
  }
  if (water !== 'none' && water !== 'unshafted') {
    const paint = clear
      ? // The sun stands before the camera there: its glint would lie on the sky the water shows.
        waterMaterial([0, 0, 0], 1, 0, air === 'farShafts' ? 0 : undefined)
      : absorbing(water === 'layer')
    const mesh = flat(sideOf(air), sideOf(air), [0, water === 'upright' ? 12 : 0, 0], paint)
    if (water === 'upright') mesh.rotation.x = 0
    stood.push(mesh)
  }
  for (const mesh of stood) world.scene.add(mesh)
  return () => {
    for (const mesh of stood) world.scene.remove(mesh)
  }
}

/** The images drawn between two looks at a view, those a view gets to be steady, and the most, of 255, a steady patch moves. */
const BATCH = 64,
  BATCHES = 30,
  STEADY = 0.5

/** `BATCH` images drawn, the programs in flight waited for before each: the last one. */
async function drawn(world: World) {
  // Counted from the first image the world shows: its session opens on its own time, longer on a busy machine.
  for (let i = 0; i < BATCH; i += lastFrameOf(world) ? 1 : 0) {
    await compiledFrame(lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
    world.render()
  }
  return imageOf(world)
}

/** The sky of `air`, the shafts of its sun off where `unshafted`. */
const skyOf = (air: Air, unshafted = false) => ({
  sun:
    air === 'farShafts'
      ? { ...FAR_SUN, shaftOcclusion: !unshafted }
      : { intensity: FAR_SUN.intensity },
  ...AIRS[air],
})

/** The image of a view once steady: `BATCH` images on, no patch has moved, and the sky, which lands between two images (`landSky`), has replaced
 *  the background `bare` of the world. */
async function steady(world: World, bare: number[]) {
  const patches = Object.values(PATCHES)
  let last: number[][] | undefined
  for (let batch = 1; batch <= BATCHES; batch++) {
    const image = await drawn(world)
    const now = patches.map((patch) => meanOf(image, patch))
    const lit = apart(meanOf(image, PATCHES.sky), bare) > 1
    if (lit && last?.every((mean, i) => apart(mean, now[i]!) <= STEADY))
      return { image, frames: batch * BATCH }
    last = now
  }
  throw new Error(`no steady image within ${BATCHES * BATCH} images`)
}

/** The views of one air, in one world: its sky and its programs are made once. */
async function show([air, views]: readonly [Air, readonly Case[]]) {
  const { world, canvas, ready } = flatWorld(
    air === 'scatteredFogOverPale' ? PALE : '#000000',
    { freezeTemporalSequences: true },
    CANVAS,
  )
  const shown = []
  try {
    await ready
    world.exposure = 1
    if (air === 'marchedHaze') world.skyQuality = { aerialFastOnOpaque: false }
    world.camera.position.set(LOOK.eye[0]!, LOOK.eye[1]!, LOOK.eye[2]!)
    world.camera.lookAt(LOOK.at[0]!, LOOK.at[1]!, LOOK.at[2]!)
    world.camera.updateMatrixWorld(true)
    const bare = meanOf(await drawn(world), PATCHES.sky)
    world.scene.sky = skyOf(air)
    for (const view of views) {
      const from = performance.now()
      const clear = stand(world, air, view)
      if (view[0] === 'unshafted') world.scene.sky = skyOf(air, true)
      await world.awaitPages()
      const { image, frames } = await steady(world, bare)
      const name = `${air}-${view[0]}${view[1] ? '-floor' : ''}`
      shown.push({ name, image, frames, ms: Math.round(performance.now() - from) })
      clear()
    }
    return shown
  } finally {
    world.dispose()
    canvas.remove()
  }
}

export async function run() {
  const watch = watchDevices(() => false)
  const bare = WATERS.map((water): Case => [water])
  const more: Partial<Record<Air, Case[]>> = {
    sky: [['upright'], ...WATERS.map((water): Case => [water, true])],
    fog: [['clearFogged']],
    farShafts: [['unshafted']],
    marchedHaze: [
      ['none', true],
      ['pure', true],
    ],
  }
  const airs = Object.keys(AIRS) as Air[]
  const shown = await inTurn(
    airs.map((air) => [air, [...bare, ...(more[air] ?? [])]] as const),
    show,
  )
  return { shown: shown.flat(), errors: watch.take().errors }
}
