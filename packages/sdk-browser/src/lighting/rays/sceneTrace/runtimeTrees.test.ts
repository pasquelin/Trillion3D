// The trees the cut's roots place (`runtimeTrees.ts`), read of the roots that changed alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { rayTracingTreeOf } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { rootWritten } from '../../../geometry/selection/rootsRevision.ts'
import { rayTracingOf } from './runtimeRays.ts'

const surface = (side: string, transparent = false) => ({
  side,
  alphaTest: 0,
  transparent,
  version: 0,
})
const sceneOf = (roots: object[]) =>
  ({ context: {}, layout: { selectionRoots: roots } }) as unknown as Parameters<
    typeof rayTracingOf
  >[0]

test('a root that joins thousands, one written and one let go are read alone, and give the trees a whole read would', () => {
  const COUNT = 3000
  const trees = Array.from({ length: 5 }, (_, k) =>
    rayTracingTreeOf([0, 0, 0, 1 + k, 0, 0, 0, 1, 0], [0, 1, 2])!,
  )
  const surfaces = [surface('front'), surface('double'), surface('front', true)]
  let reads = 0
  const counted = (k: number) => {
    let worn: object | undefined = { surface: surfaces[(k * k) % 3] }
    return Object.defineProperty({ mesh: k % 5, primitive: 0, rayTracing: trees[k % 5] }, 'worn', {
      get: () => (reads++, worn),
      set: (next) => (worn = next),
    }) as { worn?: object }
  }
  const roots = Array.from({ length: COUNT }, (_, k) => counted(k))
  const rt = sceneOf(roots),
    layout = rt.layout as { ranksEpoch: number; rootsLeft: number }
  Object.assign(layout, { ranksEpoch: 0, rootsLeft: 0 })
  const agrees = () => {
    const made = rayTracingOf(rt)!
    const read = reads
    const whole = rayTracingOf(sceneOf([...roots]))!
    for (let mesh = 0; mesh < 6; mesh++) {
      const [a, b] = [made, whole].map((of) => {
        const record = of.byPrimitive.get(mesh)?.get(0)
        return record === undefined ? undefined : of.records[16 * record + 2]
      })
      assert.equal(a, b, `mesh ${mesh}`)
    }
    reads = 0
    return read
  }
  agrees()
  roots.push(
    counted(7),
    Object.assign(counted(3), {
      mesh: 5,
      rayTracing: rayTracingTreeOf([0, 0, 0, 9, 0, 0, 0, 1, 0], [0, 1, 2])!,
    }),
  )
  assert.ok(agrees() < 10, 'those that joined')
  roots[11].worn = undefined
  layout.rootsLeft++
  rootWritten(11)
  assert.ok(agrees() < 10, 'the one let go')
  roots[12].worn = { surface: surfaces[1] }
  layout.rootsLeft++
  rootWritten(12)
  assert.ok(agrees() < 10)
})

test('a compaction names a tree again by the first root that still places it', () => {
  const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])!
  const placing = (mesh: number) => ({
    mesh,
    primitive: 0,
    rayTracing: tree,
    worn: { surface: surface('front') },
  })
  const roots = [placing(1), placing(2)]
  const rt = sceneOf(roots),
    layout = rt.layout as { ranksEpoch: number; rootsLeft: number }
  Object.assign(layout, { ranksEpoch: 0, rootsLeft: 0 })
  assert.deepEqual([...rayTracingOf(rt)!.byPrimitive.keys()], [1])
  roots.shift()
  roots.push(placing(2))
  layout.ranksEpoch++
  assert.deepEqual([...rayTracingOf(rt)!.byPrimitive.keys()], [2])
})

test('a root let go for good asks nothing of its tree, which the next root that places it names', () => {
  const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])!
  const pane = (mesh: number): { worn?: object; left?: boolean } => ({
    ...{ mesh, primitive: 0, rayTracing: tree },
    worn: { surface: surface('front', true) },
  })
  const roots = [pane(1), pane(2)]
  const rt = sceneOf(roots),
    layout = rt.layout as { ranksEpoch: number; rootsLeft: number }
  Object.assign(layout, { ranksEpoch: 0, rootsLeft: 0 })
  const flags = (mesh: number) => {
    const { byPrimitive, records } = rayTracingOf(rt)!
    return records[16 * byPrimitive.get(mesh)!.get(0)! + 2]
  }
  const before = flags(1)
  Object.assign(roots[0], { worn: undefined, left: true })
  rootWritten(0)
  layout.rootsLeft++
  assert.equal(flags(2), before, 'as translucent as it was')
})

test('the last root that places a tree let go for good has the structure stand, flags and all, till another tree comes', () => {
  const treeAt = (x: number) => rayTracingTreeOf([0, 0, 0, x, 0, 0, 0, 1, 0], [0, 1, 2])!
  const placing = (mesh: number): { worn?: object; left?: boolean } => ({
    ...{ mesh, primitive: 0, rayTracing: treeAt(1 + mesh) },
    worn: { surface: surface('double') },
  })
  const roots = [placing(1), placing(2)]
  const rt = sceneOf(roots),
    layout = rt.layout as { ranksEpoch: number; rootsLeft: number }
  Object.assign(layout, { ranksEpoch: 0, rootsLeft: 0 })
  const made = rayTracingOf(rt)
  for (const rank of [0, 1]) {
    Object.assign(roots[rank], { worn: undefined, left: true })
    rootWritten(rank)
    layout.rootsLeft++
    assert.equal(rayTracingOf(rt), made, 'not made again for a departure')
  }
  roots.push(placing(3))
  assert.deepEqual([...rayTracingOf(rt)!.byPrimitive.keys()], [3], 'those gone leave')
})
