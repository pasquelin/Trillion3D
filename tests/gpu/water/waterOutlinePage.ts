// Page of the proof of what stands in clear water or before it (`water-outline.gpu.ts`): plates that face the eye over a dark bed under
// half a metre of still water, drawn at half the display's side, then at the display's own. The rock comes out of the water, the others
// stand before it: a board, and a layer of each paint (`Paint`). Each leans a few degrees in the image, so its sides cross the pixels at
// every share. The bed is plain, then striped: over the plain one the band along each side shows how far the outline lies from the
// full-size one; over the striped one, how many places alternate beside it and within it.
import { camera } from '../../../packages/sdk-core/src/world/camera/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { inTurn } from '../../kit/turns.ts'
import type { World } from '../world/appendProof.ts'
import {
  boxOf,
  CANVAS,
  dotsIn,
  EYE,
  FOV,
  HIDDEN,
  LENS,
  LOOK_DOWN,
  PLATES,
  RIPPLES,
  ROLL,
  RUSH,
  type Bed,
  type Paint,
} from './waterOutlineCases.ts'
import { rippledWater, STEP } from './waterDotsPage.ts'
import { flat, shown, waterMaterial } from './waterTargetSizePage.ts'

const DEPTH = 0.5
/** The images read under ripples, and how many are drawn between two. */
const READS = 12
const APART = 4
/** The images a history fills in before the first one is read. */
const SETTLE = 72
/** The images drawn once the first one shows the scene: the plates and the programs land, then the history fills. */
const IMAGES = 240
/** How long a busy machine has to open a world. */
const OPENS_WITHIN_MS = 240_000
/** The stripes of the bed: how many, how far apart and how wide, metres. */
const STRIPES = { count: 90, apart: 0.041, wide: 0.017 } as const

const paint = (color: readonly [number, number, number], as: Paint = 'opaque') =>
  as === 'glass'
    ? material.meshPhysical({ color, metalness: 0, roughness: 0, transmission: 1, ior: 1 })
    : material.meshBasic({
        color,
        ...(as !== 'opaque' && {
          transparent: true,
          opacity: as === 'normal' ? 0.5 : 1,
          blending: as,
        }),
      })
const grey = (shade: number) => paint([shade, shade, shade])

/** Lays the bed, the water, which reads it on a copy `copy` times smaller than the image, and the plates in `world`, and stands the eye. */
function laid(world: World, bed: Bed, copy: number) {
  world.temporalAntialiasing = true
  world.loadingDisplay = { loadingDither: false }
  world.thinWater = {
    thinWaterReflection: 'disabled',
    thinWaterSteadyBed: true,
    thinWaterRefractionDownsample: copy,
    ...(bed === 'unfollowed' && { thinWaterVelocityOutputPass: 'none' }),
  }
  world.scene.add(light.directional({ intensity: 2, position: [6, 6, 0] }))
  world.scene.add(flat(12, 12, [0, 0, 0], grey(0.2)))
  if (bed !== 'plain')
    for (let i = 0; i < STRIPES.count; i++) {
      const x = (i - STRIPES.count / 2) * STRIPES.apart
      const stripe = flat(STRIPES.wide, 6, [x, 0.005, 0], grey(0.6))
      stripe.rotation.z = 0.4
      world.scene.add(stripe)
    }
  const rushed = bed === 'rushed' || bed === 'unfollowed'
  const ripples = rushed || bed === 'rippled' ? rippledWater(RIPPLES) : undefined
  const surface = ripples?.surface ?? waterMaterial([0, 0, 0], 1.33)
  world.scene.add(flat(10, 10, [0, DEPTH, 0], surface))
  const [down, ahead] = [Math.sin(LOOK_DOWN), Math.cos(LOOK_DOWN)]
  const clear = { color: [1, 1, 1], metalness: 0, roughness: 0, transmission: 1 } as const
  const glass = material.meshPhysical({ ...clear, ior: LENS.ior })
  const plates = PLATES.map((plate) => ({
    ...plate,
    turn: 0,
    worn: paint(plate.color, plate.paint),
  }))
  for (const { away, at, side, lean, turn, worn } of [
    ...plates,
    { ...LENS, lean: 0, worn: glass },
  ]) {
    const plate = object.mesh(geometry.plane(side, side), worn)
    plate.position.set(
      at[0],
      EYE[1] - away * down + at[1] * ahead,
      EYE[2] - away * ahead - at[1] * down,
    )
    plate.rotation.set(-LOOK_DOWN, turn, lean)
    world.scene.add(plate)
  }
  world.camera = camera.perspective({ fov: FOV })
  world.camera.position.set(...EYE)
  world.camera.lookAt(0, 0, 0)
  if (bed === 'rolled') world.camera.rotateZ(ROLL)
  return ripples && { graph: ripples.graph, step: rushed ? RUSH * STEP : STEP }
}

/** What the zones of `HIDDEN` show over the images `drawImage` draws: the places that alternate, and a pixel's change an image, the mean of
 *  `READS` of them. */
async function followed(world: World, drawImage: () => Promise<void>) {
  const zones = Object.entries(HIDDEN).map(([name, box]) => ({ name, pixels: boxOf(box) }))
  const sums = zones.map(({ name }) => ({ name, dots: 0, change: 0 }))
  for (let read = 0; read < READS; read++) {
    for (let n = 0; n < APART; n++) await drawImage()
    const before = await canvasImage(world)
    await drawImage()
    const after = await canvasImage(world)
    zones.forEach(({ pixels }, k) => {
      const moved = pixels.reduce(
        (sum, i) => sum + Math.abs(after[i * 4 + 1]! - before[i * 4 + 1]!),
        0,
      )
      sums[k]!.dots += dotsIn(after, pixels) / READS
      sums[k]!.change += moved / pixels.length / READS
    })
  }
  return sums
}

export async function run() {
  const watch = watchDevices(() => false)
  const worlds = [
    { bed: 'plain', scale: 0.5 },
    { bed: 'plain', scale: 1 },
    { bed: 'striped', scale: 0.5 },
    { bed: 'striped', scale: 1 },
    { bed: 'rolled', scale: 0.5 },
    { bed: 'rippled', scale: 0.5 },
    { bed: 'rippled', scale: 1 },
    { bed: 'rippled', scale: 0.5, copy: 2 },
    { bed: 'rushed', scale: 0.5 },
    { bed: 'rushed', scale: 1 },
    { bed: 'unfollowed', scale: 0.5 },
  ] as const
  return {
    images: await inTurn(worlds, async (seen) => {
      const { bed, scale } = seen
      const copy = 'copy' in seen ? seen.copy : 1
      let zones: Awaited<ReturnType<typeof followed>> | undefined
      const told = await shown(bed, CANVAS, scale, watch, async (world) => {
        const ripples = laid(world, bed, copy)
        let time = 0
        // None is presented before the programs land.
        const canvas = world.canvas.getContext('webgpu') as unknown as { current: unknown }
        const presented = () => !!canvas.current
        const drawImage = async () => {
          await compiledFrame(lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
          // Still until its first image: a surface written at every image can hold that one back for good.
          if (presented()) ripples?.graph.set('clock', time * ripples.step)
          time++
          world.render()
        }
        const refused = performance.now() + OPENS_WITHIN_MS
        for (let n = 0; n < IMAGES; n += lastFrameOf(world)?.residentPages && presented() ? 1 : 0) {
          if (!n && performance.now() > refused) {
            const pages = lastFrameOf(world)?.residentPages
            throw new Error(
              `the world never opened: ${time} images, ${pages} pages, ${presented()}`,
            )
          }
          await drawImage()
        }
        if (ripples) {
          // Told again from the start: every scale and every play shows the same ripples.
          time = 0
          for (let n = 0; n < SETTLE; n++) await drawImage()
          zones = await followed(world, drawImage)
          // At full size, the last instant stands till its image is whole: a moving one trails there as well.
          for (let n = 0; scale === 1 && n < SETTLE; n++) {
            time--
            await drawImage()
          }
        }
      })
      return { ...told, bed, scale, copy, zones }
    }),
  }
}
