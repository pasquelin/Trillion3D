// The page of `covered-ground.gpu.ts` (#1868): a ground covered with small blocks under the sun, all behind the eye, seen in a mirror that
// fills the image, and, a twin, by the eye the mirror stands for, on the mirror's other side. The image shows no block outside the
// mirror, and one of `SIDE` metres holds no imprint past fifty half sides from the eye: what the mirror shows of the far ones is
// the light a hit no imprint lights is given.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { flat, held, openWorld, SIZE } from '../frame/referenceWorld.ts'
import { shown } from '../frame/referenceReads.ts'

type World = ReturnType<typeof createWorld>

/** The height of the ground under the eye, metres. */
const GROUND = -4
/** A block's side and the step of their rows, metres; the columns and the rows of them, the first `FIRST` metres behind the mirror. */
const SIDE = 0.2
const STEP = 0.4
const COLUMNS = 100
const ROWS = 110
const FIRST = 6
/** The rows of the image read: the blocks a few metres from the mirror, and those under the horizon. */
const READ = { near: [54, 62], far: [38, 42] } as const

/** The ground and its blocks, of one green, and their sun, before them as the mirror sees them. */
function coveredGround(world: World) {
  const green = material.meshStandard({ color: 0x40a040, roughness: 1 })
  const ground = object.mesh(geometry.box(80, 0.2, 80), green)
  ground.position.set(0, GROUND - 0.1, 40)
  const blocks = object.instanced(geometry.box(SIDE, SIDE, SIDE), green, COLUMNS * ROWS)
  for (let k = 0; k < COLUMNS * ROWS; k++) {
    const x = ((k % COLUMNS) - (COLUMNS - 1) / 2) * STEP
    const z = FIRST + Math.floor(k / COLUMNS) * STEP
    blocks.setMatrixAt(k, math.matrix4().makeTranslation(x, GROUND + SIDE / 2, z))
  }
  blocks.instanceMatrix.needsUpdate = true
  for (const each of [ground, blocks]) {
    each.castShadow = true
    world.scene.add(each)
  }
  world.scene.add(light.directional({ intensity: 3, position: [-3, 6, -3], castShadow: true }))
}

/** The mean green of the image's `rows`, over the middle half of its columns. */
function greenOf(rgba: Uint8Array, [from, to]: readonly [number, number]) {
  const greens: number[] = []
  for (let y = from; y < to; y++)
    for (let x = SIZE.width / 4; x < (3 * SIZE.width) / 4; x++)
      greens.push(rgba[(y * SIZE.width + x) * 4 + 1]!)
  return mean(greens)
}

/** The ground in the mirror, or, without `mirror`, by the eye behind it: the light of its near and far rows. */
async function drawn(mirror: boolean) {
  const made = await openWorld(undefined, (world) => {
    coveredGround(world)
    if (!mirror) return
    const wall = object.mesh(
      geometry.box(12, 7, 0.1),
      material.meshStandard({ color: 0xffffff, metalness: 1, roughness: 0 }),
    )
    wall.position.set(0, 0, -0.05)
    wall.castShadow = false
    world.scene.add(wall)
  })
  try {
    const { world } = made
    if (!mirror) {
      world.camera.position.set(0, 0, -world.camera.position.z)
      world.camera.lookAt(0, 0, 0)
      world.camera.updateMatrixWorld(true)
    }
    flat(world)
    await held(world)
    const rgba = await shown(made)
    return { near: greenOf(rgba, READ.near), far: greenOf(rgba, READ.far) }
  } finally {
    made.close()
  }
}

/** The mirror's view and the eye's behind it. */
export async function run() {
  return {
    eye: await drawn(false),
    mirror: await drawn(true),
  }
}
