// #1867, the work of a ray against a mesh that deforms (the shipped walk and the shipped posing kernels run in JavaScript,
// `sceneTraceDeform.fixture.ts`). Boxes grown by how far the joints move let each ray through nearly every box of a long skeleton: thirty
// such bodies made the device drop the command buffer. The boxes over the posed vertices keep a ray's work what it is at rest, and a bound
// stops a ray whatever the tree. Mutants, each red: a node's box left at rest or grown by the pose's reach; a depth posed before the one
// under it; a triangle, or a node, not counted by the bound.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { cast } from './sceneTraceDeform.fixture.ts'

const JOINTS = 60,
  HEIGHT = 1.8
/** A body of `JOINTS` joints up its height, each vertex on the four about it. */
function body() {
  const g = geometry.cylinder(0.25, 0.3, HEIGHT, 12, 60, true).translate(0, HEIGHT / 2, 0)
  const at = g.getAttribute('position')!
  const joints: number[] = [],
    weights: number[] = []
  for (let v = 0; v < at.count; v++) {
    const k = Math.min(JOINTS - 1, Math.floor((at.getY(v) / HEIGHT) * JOINTS))
    const near = [k, k + 1, k - 1, k + 2]
    for (const j of near) joints.push(Math.max(0, Math.min(JOINTS - 1, j)))
    weights.push(0.4, 0.3, 0.2, 0.1)
  }
  g.setAttribute('skinIndex', new BufferAttribute(new Uint32Array(joints), 4))
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4))
  return g
}

/** The palette of the chain each joint of which turns by `angle` about z. */
function bent(angle: number) {
  const palette: number[] = []
  let x = 0,
    y = 0
  for (let j = 0; j < JOINTS; j++) {
    const before = j * angle,
      own = (j + 1) * angle,
      rise = (j * HEIGHT) / JOINTS
    if (j) {
      x -= (Math.sin(before) * HEIGHT) / JOINTS
      y += (Math.cos(before) * HEIGHT) / JOINTS
    }
    const [c, s] = [Math.cos(own), Math.sin(own)]
    palette.push(c, -s, 0, x + s * rise, s, c, 0, y - c * rise, 0, 0, 1, 0)
  }
  return { palette, weights: [] }
}

/** The rays of a grid that looks along -z at where the body stands or leans. */
const grid = Array.from({ length: 33 }, (_, k) => [
  -1.2 + 0.2 * (k % 11),
  0.33 + 0.55 * Math.floor(k / 11),
  4,
])

test('a long skeleton bent whole costs a ray no more than a few times what it costs at rest', (t) => {
  const g = body()
  const work = (pose: ReturnType<typeof bent> | undefined) => {
    const rays = grid.map((origin) => cast(t, g, pose, origin, [0, 0, -1]))
    return {
      hits: rays.filter(({ hit }) => hit).length,
      most: maxOf(rays.map(({ spent }) => spent)),
    }
  }
  const rest = work(undefined),
    posed = work(bent(0.018))
  assert.ok(rest.hits > 5 && posed.hits > 5, `${rest.hits} and ${posed.hits} rays meet the body`)
  assert.ok(posed.most <= 4 * rest.most, `${posed.most} nodes and triangles, ${rest.most} at rest`)
})

test('a ray that has gone through as many nodes and triangles as the bound stops, incomplete', (t) => {
  const g = body(),
    origin = [0, 0.93, 4],
    direction = [0, 0, -1]
  const whole = cast(t, g, undefined, origin, direction)
  assert.ok(whole.hit && whole.whole && whole.spent > 4)
  const stopped = cast(t, g, undefined, origin, direction, { ST_MOST_WORK: 3 })
  assert.deepEqual([stopped.hit, stopped.whole], [false, false])
  assert.equal(stopped.spent, 3, 'no node opened and no triangle tested past it')
})
