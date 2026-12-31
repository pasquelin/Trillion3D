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
import { SCENE_TRACE_PROBE } from './sceneTraceProbe.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'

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

type Box = { low: number[]; high: number[] }

/** A box that holds nothing yet, and `box` grown to hold the corners `low` and `high`. */
const empty = (): Box => ({
  low: [Infinity, Infinity, Infinity],
  high: [-Infinity, -Infinity, -Infinity],
})
function hold(box: Box, low: number[], high = low) {
  for (let a = 0; a < 3; a++) {
    box.low[a] = Math.min(box.low[a], low[a])
    box.high[a] = Math.max(box.high[a], high[a])
  }
}

type Child = { box: Box; offset: number; count: number; present: boolean }
type Reads = {
  stDeformOf(placement: number, record: number): { nodes: number }
  stPosedHead(rank: number, deform: object): object
  stPosedOpen(node: object, file: number, rank: number, deform: object): { scale: number[] }
  stChild(node: object, slot: number, inst: object): Child
  stTrianglePoints(ti: number, first: number, deform: object): Record<'a' | 'b' | 'c', number[]>
}

// The rays read a posed node as one of the file: its children's boxes in a byte a bound. Mutants, each red: a greatest corner rounded down; a
// least one rounded up; an axis written for another; the grid of twice the step.
test('each child box of a posed node holds the posed triangles under it, no more than two steps of its grid past them', (t) => {
  const { reads } = cast(t, body(), bent(0.018), [0, 0, 4], [0, 0, -1])
  const names = ['stDeformOf', 'stPosedHead', 'stPosedOpen', 'stChild', 'stTrianglePoints']
  const run = shaderRun<Reads>(SCENE_TRACE_PROBE, names, { ...reads })
  const deform = run.stDeformOf(0, 0),
    inst = { firstNode: 0, firstTriangle: 0 }
  let triangles = 0
  /** What lies under the node, exactly, the box it says of each child checked against it. */
  const under = (rank: number): Box => {
    const node = run.stPosedOpen(run.stPosedHead(rank, deform), rank, rank, deform),
      whole = empty()
    for (let slot = 0; slot < 8; slot++) {
      const { box, offset, count, present } = run.stChild(node, slot, inst)
      if (!present) continue
      const own = count ? empty() : under(offset)
      for (let k = 0; k < count; k++, triangles++)
        for (const p of Object.values(run.stTrianglePoints(offset + k, 0, deform))) hold(own, p)
      for (let a = 0; a < 3; a++)
        for (const past of [own.low[a] - box.low[a], box.high[a] - own.high[a]])
          assert.ok(past >= 0 && past <= 2 * node.scale[a], `node ${rank}, ${slot}: ${past}`)
      hold(whole, own.low, own.high)
    }
    // A power of two no larger than its box asks: the greatest side takes more than half its 255 steps.
    const sides = [0, 1, 2].map((a) => (whole.high[a] - whole.low[a]) / node.scale[a])
    assert.ok(maxOf(sides) > 127 && maxOf(sides) <= 255.01, `node ${rank}: ${sides} steps`)
    return whole
  }
  under(0)
  assert.ok(triangles > 1000, `${triangles} triangles`)
})

// Review of the bound: it stopped a ray whatever the setting, and a mesh that does not deform counted. Mutants, each red: the setting read no
// more; a mesh at rest counted.
test('a ray through a posed mesh stops at the bound, incomplete, or at the setting where it is higher', (t) => {
  const g = body(),
    pose = bent(0),
    shot = (bound?: object, posed: ReturnType<typeof bent> | undefined = pose) =>
      cast(t, g, posed, [0, 0.93, 4], [0, 0, -1], { ...bound })
  const whole = shot()
  assert.ok(whole.hit && whole.whole && whole.spent > 4)
  const stopped = shot({ ST_MOST_WORK: 3, maxIterations: 1 })
  assert.deepEqual([stopped.hit, stopped.whole], [false, false])
  assert.equal(stopped.spent, 3, 'no node opened and no triangle tested past it')
  assert.equal(shot({ ST_MOST_WORK: 1, maxIterations: 4 }).spent, 4, 'the setting, higher')
  const asked = shot({ ST_MOST_WORK: 3, maxIterations: whole.spent })
  assert.deepEqual([asked.whole, asked.distance], [true, whole.distance], 'a setting high enough')
})

test('a ray through a mesh that does not deform counts none of its nodes and triangles', (t) => {
  const rest = cast(t, body(), undefined, [0, 0.93, 4], [0, 0, -1])
  const bound = { ST_MOST_WORK: 0, maxIterations: rest.spent - 1 }
  const bounded = cast(t, body(), undefined, [0, 0.93, 4], [0, 0, -1], bound)
  assert.deepEqual(
    [bounded.whole, bounded.hit, bounded.distance, bounded.spent],
    [true, true, rest.distance, rest.spent],
  )
})
