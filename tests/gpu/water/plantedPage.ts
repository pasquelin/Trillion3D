// Page of the proofs of an object standing in still, clear thin water (`water-reflection.gpu.ts`, `water-pole.gpu.ts`): a
// red box and a red wall that give their own light, their reflection traced or off, and a leaning pole of one colour above the water and another under it.
import { camera } from '../../../packages/sdk-core/src/world/camera/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { inTurn } from '../../kit/turns.ts'
import { frame, type World } from '../world/appendProof.ts'
import {
  BED,
  BOX,
  CANVAS,
  DEPTH,
  FIELD,
  POLE,
  VIEWS,
  WALL,
  type PlantedView,
} from './plantedCases.ts'
import { flat, shown, waterMaterial } from './waterTargetSizePage.ts'

const paint = (color: readonly [number, number, number]) => material.meshBasic({ color })

/** A black surface that gives the light `color`: what the scene's own trace of a ray finds of it off the screen too. */
const glow = (color: readonly [number, number, number]) =>
  material.meshStandard({ color: 0x000000, roughness: 1, emissive: color })

/** A block standing on the bed, a metre deep behind its front face. */
function standing({ color, half, top, front }: typeof BOX) {
  const mesh = object.mesh(geometry.box(2 * half, top + DEPTH, 1), glow(color))
  mesh.position.set(0, (top - DEPTH) / 2, front - 0.5)
  return mesh
}

/** The part of the pole from `from` to `to` metres along it from its foot. */
function stretch(from: number, to: number, color: readonly [number, number, number]) {
  const mesh = object.mesh(geometry.box(2 * POLE.half, to - from, 2 * POLE.half), paint(color)),
    middle = (from + to) / 2,
    [x, y, z] = POLE.foot
  mesh.position.set(x - Math.sin(POLE.turn) * middle, y + Math.cos(POLE.turn) * middle, z)
  mesh.rotation.z = POLE.turn
  return mesh
}

const waterline = DEPTH / Math.cos(POLE.turn)
const STANDING: Record<PlantedView, () => ReturnType<typeof flat>[]> = {
  box: () => [standing(BOX)],
  wall: () => [standing(WALL)],
  pole: () => [
    stretch(0, waterline, POLE.under),
    stretch(waterline, waterline + POLE.out, POLE.above),
  ],
}

/** An image of the proofs: its view, under the water or not, the water's reflection traced or not. */
interface Pictured {
  view: PlantedView
  water: boolean
  reflection: 'enabled' | 'disabled'
}

async function draw(world: World, { view, water, reflection }: Pictured) {
  world.scene.add(light.directional({ intensity: 2, position: [6, 6, 0] }))
  world.scene.add(flat(80, 80, [0, -DEPTH, 0], paint(BED)))
  for (const mesh of STANDING[view]()) world.scene.add(mesh)
  if (water) {
    world.thinWater = { thinWaterReflection: reflection }
    world.scene.add(flat(40, 40, [0, 0, 0], waterMaterial([0, 0, 0], 1.33)))
  }
  world.camera = camera.perspective({ fov: FIELD })
  await frame(world, VIEWS[view])
}

const picture = (images: readonly Pictured[]) => {
  const watch = watchDevices(() => false)
  return inTurn(images, (image) =>
    shown(JSON.stringify(image), CANVAS, 1, watch, (world) => draw(world, image)),
  )
}

/** The box, then the wall, each with the reflection traced and off. */
export const reflected = async () => ({
  images: await picture(
    (['box', 'wall'] as const).flatMap((view) =>
      (['enabled', 'disabled'] as const).map((reflection) => ({ view, water: true, reflection })),
    ),
  ),
})

/** The pole, dry then in the water, no reflection over it. */
export const planted = async () => ({
  images: await picture(
    [false, true].map((water) => ({
      view: 'pole' as const,
      water,
      reflection: 'disabled' as const,
    })),
  ),
})
