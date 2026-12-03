// A ray meets both faces of a triangle mesh's or a height field's triangles, as Jolt's closest-hit
// ray does: a floor is hit from below as from above (`castRayPastHoles`, `terrain.cpp`).
// Needs the module built with the rays' back faces (layout 25).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import { MOTION, SHAPE } from '../../../sdk-core/src/physics/layout.ts'
import { fieldModule, fieldOf } from './heightField.fixture.ts'
import { hitCoordinate, startModule } from './module.fixture.ts'
import { body, id } from './records.fixture.ts'

/** A floor 4 m a side at y 1, its two triangles of one winding. */
const FLOOR = [-2, 1, -2, 2, 1, -2, 2, 1, 2, -2, 1, 2]
const FLOOR_TRIANGLES = [0, 2, 1, 0, 3, 2]

/** Asserts a ray straight down onto `x, z` and one straight up both meet the ground at `y`. */
function hitBothWays(
  height: (origin: number[], travel: number[]) => number,
  x: number,
  z: number,
  y: number,
) {
  const above = height([x, y + 5, z], [0, -10, 0]),
    below = height([x, y - 5, z], [0, 10, 0])
  assert.ok(Math.abs(above - y) < 1e-4, `from above at ${above}`)
  assert.ok(Math.abs(below - y) < 1e-4, `from below at ${below}`)
}

test('a ray meets a static triangle floor from above and from below', async () => {
  const jolt = await startModule()
  const writer = new CommandWriter()
  writer.add({
    ...body(id(0), MOTION.static, 0, 1),
    shape: SHAPE.triangles,
    vertices: FLOOR,
    indices: FLOOR_TRIANGLES,
  })
  jolt.step(writer.take(), 0)
  hitBothWays((origin, travel) => hitCoordinate(jolt, origin, travel), 0.5, 0.25, 1)
})

test('a ray meets a height field from above and from below', async () => {
  const ground = await fieldModule(
    fieldOf(9, () => 1.5),
    [-4, 0, -4],
  )
  ground.run(1)
  hitBothWays((origin, travel) => hitCoordinate(ground.jolt, origin, travel), 0.3, 0.6, 1.5)
})
