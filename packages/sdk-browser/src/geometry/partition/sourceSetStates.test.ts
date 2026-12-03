// What a partition's sources ask of its cells (`sourceSet.ts`): activated while one of them asks
// it, each cell activated by a source that asks it and meets it — only loaded by those that load
// it —; whether a source stands past the key the frame cut for it, by the update's own cut; and
// the distinct eyes the rows are sized by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { box, frame, grids, setOf, shape, sourceAt } from './sourceSet.fixture.ts'
import { shapePose } from './sourcePose.ts'

test('what the sources ask of the cells: activated while one of them asks it', () => {
  const { set, streaming } = setOf()
  /** What the sources ask, the camera asking `view`. */
  const weigh = (view: 'loaded' | 'activated') => {
    streaming.targetState = view
    return set.weigh()
  }
  frame(set, undefined)
  assert.equal(weigh('loaded'), false, "the camera's own")
  assert.equal(set.activating, false)
  assert.equal(set.splits, false)
  const preload = sourceAt(0, 0, 0, { targetState: 'loaded' })
  frame(set, { revision: 1, sources: [preload] })
  assert.equal(weigh('loaded'), false)
  frame(set, { revision: 2, sources: [preload, sourceAt(0, 0, 0)] })
  assert.equal(weigh('loaded'), true)
  assert.equal(set.splits, true, 'the camera only loads, a source activates')
  // The camera's state counts while it streams.
  frame(set, { revision: 3, sources: [preload] })
  assert.equal(weigh('activated'), true)
  streaming.cameraSource = false
  frame(set, { revision: 4, sources: [preload] })
  assert.equal(weigh('activated'), false)
  assert.equal(set.splits, false)
})

test('a cell is activated by a source that asks it and meets it, only loaded by those that load it', () => {
  const { set, streaming } = setOf()
  // The camera activates around the origin; a source 500 m away only loads around it.
  frame(set, { revision: 1, sources: [sourceAt(500, 0, 0, { targetState: 'loaded' })] })
  assert.equal(set.weigh(), true)
  assert.equal(set.splits, true)
  assert.equal(set.meets(box(510), 0, grids[0]), true, 'wished: loaded')
  assert.equal(set.activates(box(510), 0, grids[0]), false, 'not activated')
  assert.equal(set.activates(box(10), 0, grids[0]), true, "the camera's")
  // The camera only loading, a source activating: the reverse.
  streaming.targetState = 'loaded'
  frame(set, { revision: 2, sources: [sourceAt(500, 0, 0)] })
  assert.equal(set.weigh(), true)
  assert.equal(set.activates(box(10), 0, grids[0]), false, "the camera's only loaded")
  assert.equal(set.activates(box(510), 0, grids[0]), true)
})

test("a page's source standing past the key the frame cut for it is told; one within a quantum is not", () => {
  const { set, streaming } = setOf()
  const source = sourceAt(100, 0, 100)
  frame(set, { revision: 1, sources: [source] })
  assert.equal(set.stale(undefined, streaming), false)
  assert.equal(set.stale([source], streaming), false)
  source.object.position.set(101, 0, 101)
  assert.equal(set.stale([source], streaming), false, 'within its square')
  source.object.position.set(5000, 0, 0)
  assert.equal(set.stale([source], streaming), true, 'teleported')
  assert.equal(set.stale(undefined, streaming), true, 'every source')
  assert.equal(set.stale([sourceAt(0, 0, 0)], streaming), false, 'another one asked: not it')
  frame(set, { revision: 1, sources: [source] })
  assert.equal(set.stale([source], streaming), false, 'a frame cut it there')
  // Cut by the settings asked: squares of 1 km hold the step of 10 m it takes now.
  source.object.position.set(5010, 0, 0)
  assert.equal(set.stale([source], streaming), true, 'past a square of 4 m')
  streaming.locationQuantization = 1000
  frame(set, { revision: 1, sources: [source] })
  source.object.position.set(5020, 0, 0)
  assert.equal(set.stale([source], streaming), false, 'within one of 1 km')
})

test('on a grid read in 2D a source stepping up or pitching wishes nothing again; in 3D it does', () => {
  for (const [scheme, zCulling, again] of [
    ['spatialHash', false, false],
    ['spatialHash', true, true],
    ['hashSet', false, true],
  ] as const) {
    const { set } = setOf({ worldStreamingZCulling: zCulling }, scheme)
    const source = sourceAt(100, 0, 100)
    const feed = { revision: 1, sources: [source] }
    frame(set, feed)
    const first = set.moves
    source.object.position.set(100, 50, 100)
    frame(set, feed)
    assert.equal(set.moves > first, again, `${scheme} ${zCulling}: 50 m up`)
  }
})

test("a shape is placed by its node's rotation and position, never its scale", () => {
  // A root whose first grid does not lie flat: the node's whole rotation turns the shape.
  const { set, streaming } = setOf({}, 'hashSet', false)
  streaming.cameraSource = false
  const ahead = shape({ useGridRange: false, radius: 5, location: [0, 0, -200] })
  const source = sourceAt(0, 0, 0, { shapes: [ahead] })
  source.object.scale.set(2, 2, 2)
  frame(set, { revision: 1, sources: [source] })
  assert.equal(set.meets(box(0, -200), 0, grids[0]), true, '200 m ahead, as it says')
  assert.equal(set.meets(box(0, -400), 0, grids[0]), false, 'not scaled')
  // Off the ground, a shape keeps its own height.
  const lifted = sourceAt(0, 7, 0, { shapes: [shape({ location: [0, 300, 0] })] })
  frame(set, { revision: 2, sources: [lifted] })
  assert.equal(set.others!.eyes[1], 307)
})

test('the rows are sized by the distinct eyes that stream a main grid', () => {
  const { set } = setOf()
  const hlodOnly = sourceAt(0, 0, 0, { targetGrids: ['MainPartition:far'] })
  frame(set, { revision: 1, sources: [hlodOnly, sourceAt(0, 0, 0)] })
  assert.equal(set.views, 2, 'the camera and the source that streams the main grid')
  // A car's two shapes at its node: one eye. A shape off its node: another.
  const car = sourceAt(0, 0, 0, {
    shapes: [shape({ sector: true, sectorAngle: 60, rangeScale: 2 }), shape({ rangeScale: 0.5 })],
  })
  frame(set, { revision: 2, sources: [car] })
  assert.deepEqual([set.views, set.others!.count], [2, 1], 'the camera and the car')
  const trailer = sourceAt(0, 0, 0, {
    shapes: [shape({}), shape({ location: [0, 0, 20] }), shape({ rangeScale: 3 })],
  })
  frame(set, { revision: 3, sources: [trailer] })
  assert.deepEqual([set.views, set.others!.count], [3, 2])
  // On flat grids a shape's height is dropped: one above another is the same eye.
  const mast = sourceAt(0, 0, 0, { shapes: [shape({}), shape({ location: [0, 30, 0] })] })
  frame(set, { revision: 4, sources: [mast] })
  assert.deepEqual([set.views, set.others!.count], [2, 1])
})

test("a shape's pose on flat grids: its node's yaw, its node's height, its axis on the ground", () => {
  const node = sourceAt(10, 7, 0).object
  node.rotation.set(-Math.PI / 4, Math.PI / 2, 0, 'YXZ')
  const [point, way] = [
    [0, 0, 0],
    [0, 0, 0],
  ]
  const pitched = shape({ location: [0, 300, -20], axis: [0, -1, -1] })
  shapePose(node, pitched, true, point, way)
  const round = (values: number[]) => values.map((value) => Math.round(value * 1e6) / 1e6 + 0)
  assert.deepEqual(
    round(point),
    [-10, 7, 0],
    '20 m ahead, its node turned a quarter, at its height',
  )
  assert.deepEqual(round(way), [-1, 0, 0], 'ahead, on the ground')
  shapePose(node, pitched, false, point, way)
  assert.notEqual(round(point)[1], 7, 'off the ground, its own height')
})
