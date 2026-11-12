// The scene the shadow proofs cast on: a floor and a box standing on it, over a dark background, read at
// exposure 1 (`perLightShadowPage.ts`, `keepsNothingHoldPage.ts`).
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'

/** A floor of 12 by 8 metres, its top at 0, and a box of 1.2 metres standing on it at `x`, laid in
 *  `world` at exposure 1 over a dark background; the box. */
export function boxOnFloor(world: ReturnType<typeof createWorld>, x: number) {
  world.exposure = 1
  world.scene.background = math.color('#15171d')
  const floor = object.mesh(geometry.box(12, 0.2, 8), material.meshStandard({ color: '#c9bba5' }))
  floor.position.set(0, -0.1, 0)
  const block = object.mesh(
    geometry.box(1.2, 1.2, 1.2),
    material.meshStandard({ color: '#a8784c' }),
  )
  block.position.set(x, 0.6, 0)
  world.scene.add(floor, block)
  return block
}
