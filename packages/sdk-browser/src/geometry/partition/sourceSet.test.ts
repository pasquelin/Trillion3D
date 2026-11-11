// Every streaming source of a partition at once (`sourceSet.ts`): the camera alone answers as its
// own source does; a page's source wishes the cells around its node beside it, or alone once the
// camera is no source; a source streams the grids it targets, by name, by the shapes it names; a
// cell several sources wish ranks by the highest of their priorities, then as the reference merges
// their distances; a page's source moving within a quantum keeps the plan.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { loadsBefore } from './loadOrder.ts'
import type { PartitionFeed, SourceRecord } from './sourceFeed.ts'
import { box, cell, frame, grids, setOf, shape, sourceAt, unnamed } from './sourceSet.fixture.ts'

test('the camera alone: every answer is its own source', () => {
  const { set, camera, streaming } = setOf()
  frame(set, undefined)
  camera.set([0, 0, 0], [0, 0, -1])
  for (const x of [0, 60, 99, 101, 400]) {
    assert.equal(set.meets(box(x), 0, grids[0]), camera.meets(box(x), 0, grids[0]), `${x} m`)
    const a = set.ranked(box(x), 0, 100, cell(), grids[0]),
      b = camera.ranked(box(x), 0, 100, cell())
    assert.deepEqual([a.distance, a.raw], [b.distance, b.raw])
    assert.equal(a.source, 128, "the camera's priority")
  }
  assert.equal(set.radius(grids[0]), 100)
  assert.equal(set.others, undefined, 'the walks read the eye alone')
  assert.equal(set.views, 1)
  // An empty feed is the camera alone too.
  frame(set, { revision: 0 })
  assert.equal(set.others, undefined)
  // Its tests and reaches are the camera's own functions, no call more; every source's while a
  // page's streams, the camera's again once none does.
  const own = () => [set.meets, set.radius, set.farthest, set.turns]
  const cameras = [camera.meets, camera.radius, camera.farthest, camera.turns]
  assert.deepEqual(own(), cameras)
  frame(set, { revision: 1, sources: [sourceAt(500, 0, 0)] })
  assert.ok(own().every((answer, at) => answer !== cameras[at]))
  frame(set, { revision: 2, sources: [] })
  assert.deepEqual(own(), cameras)
  // The camera no source, the feed as it was: nothing is wished, nothing reached.
  streaming.cameraSource = false
  frame(set, { revision: 2, sources: [] })
  assert.equal(set.meets(box(0), 0, grids[0]), false)
  assert.equal(set.radius(grids[0]), 0)
})

test("a page's source wishes the cells around its node, beside the camera or alone", () => {
  const { set, streaming } = setOf()
  const feed: PartitionFeed = { revision: 1, sources: [sourceAt(500, 0, 0)] }
  frame(set, feed)
  assert.equal(set.meets(box(0), 0, grids[0]), true, "the camera's")
  assert.equal(set.meets(box(550), 0, grids[0]), true, "the source's")
  assert.equal(set.meets(box(250), 0, grids[0]), false, "neither's")
  assert.deepEqual([...set.others!.eyes], [500, 0, 0])
  assert.equal(set.others!.view, true)
  assert.equal(set.views, 2)
  // The camera no source: its cells are wished no more, what `meets` says moved — the update's key
  // holds the switch (`streamingUpdate.ts`): no move counted.
  const [revision, moves] = [set.revision, set.moves]
  streaming.cameraSource = false
  frame(set, feed)
  assert.ok(set.revision > revision)
  assert.equal(set.moves, moves)
  assert.equal(set.meets(box(0), 0, grids[0]), false)
  assert.equal(set.meets(box(550), 0, grids[0]), true)
  assert.equal(set.others!.view, false)
  assert.equal(set.views, 1)
  // Neither: nothing is wished, nothing reached.
  frame(set, { revision: 2, sources: [] })
  assert.equal(set.meets(box(550), 0, grids[0]), false)
  assert.equal(set.radius(grids[0]), 0)
  assert.equal(set.views, 0)
  // A source that does not stream is none.
  frame(set, { revision: 3, sources: [sourceAt(500, 0, 0, { enabled: false })] })
  assert.equal(set.meets(box(550), 0, grids[0]), false)
})

test('a source streams the grids it targets, by name whatever its case, every grid when it names none', () => {
  const { set, streaming } = setOf()
  streaming.cameraSource = false
  const on = (own: Partial<SourceRecord>, revision: number) => {
    frame(set, { revision, sources: [sourceAt(0, 0, 0, own)] })
    return [set.meets(box(10), 0, grids[0]), set.meets(box(10), 0, grids[1])]
  }
  assert.deepEqual(on({}, 1), [true, true])
  const far = ['mainpartition:FAR']
  assert.deepEqual(on({ targetGrids: far }, 2), [false, true], 'the HLOD grid alone')
  assert.deepEqual(on({ targetGrids: far, targetBehavior: 'exclude' }, 3), [true, false])
  assert.deepEqual(on({ targetBehavior: 'exclude' }, 4), [true, true], 'none excluded')
  assert.equal(set.radius(grids[1]), 50)
  frame(set, { revision: 5, sources: [sourceAt(0, 0, 0, { targetGrids: ['MainPartition'] })] })
  assert.equal(set.radius(grids[1]), 0, 'a grid no source targets is reached by none')
  // A grid with no name: streamed by a source that names none, named by no list.
  assert.equal(set.meets(box(10), 0, unnamed), false)
  frame(set, {
    revision: 6,
    sources: [sourceAt(0, 0, 0, { targetGrids: far, targetBehavior: 'exclude' })],
  })
  assert.equal(set.meets(box(10), 0, unnamed), true)
  frame(set, { revision: 7, sources: [sourceAt(0, 0, 0)] })
  assert.equal(set.meets(box(10), 0, unnamed), true)
})

test("a source's shapes: a radius of its own, a point off its node, a sector along its axis", () => {
  const { set, streaming } = setOf()
  streaming.cameraSource = false
  const meets = (shapes: SourceRecord['shapes'], at: number[], revision: number) => {
    frame(set, { revision, sources: [sourceAt(0, 0, 0, { shapes })] })
    return set.meets(at, 0, grids[0])
  }
  // 30 m away: within the grid's range, out of a radius of 20 m, in one of 40 m.
  assert.equal(meets([], box(30), 1), true)
  assert.equal(meets([shape({ useGridRange: false, radius: 20 })], box(30), 2), false)
  assert.equal(meets([shape({ useGridRange: false, radius: 40 })], box(30), 3), true)
  assert.equal(meets([shape({ rangeScale: 0.2 })], box(30), 4), false, '20 m of the grid')
  // A shape 300 m ahead of its node.
  assert.equal(meets([shape({ location: [300, 0, 0] })], box(330), 5), true)
  assert.equal(meets([shape({ location: [300, 0, 0] })], box(30), 6), false)
  // A sector of 90° along the node's forward, `-z`: a cell ahead, none behind; several shapes
  // meet what either meets.
  const sector = shape({ sector: true, sectorAngle: 90 })
  assert.equal(meets([sector], box(0, -50), 7), true, 'ahead')
  assert.equal(meets([sector], box(0, 50), 8), false, 'behind')
  const behind = shape({ sector: true, sectorAngle: 90, axis: [0, 0, 1] })
  assert.equal(meets([sector, behind], box(0, 50), 9), true, 'the second shape opens behind')
  // The node turned half a turn: its forward is `+z`.
  const turned = sourceAt(0, 0, 0, { shapes: [sector] })
  turned.object.rotation.y = Math.PI
  frame(set, { revision: 10, sources: [turned] })
  assert.equal(set.meets(box(0, 50), 0, grids[0]), true)
  // On grids that lie flat a shape turns with its node's yaw alone, never scaled: a node pitched
  // down 45°, scaled twice, puts a point 200 m ahead 200 m ahead on the ground.
  const ahead = sourceAt(0, 0, 0, {
    shapes: [shape({ useGridRange: false, radius: 5, location: [0, 0, -200] })],
  })
  ahead.object.rotation.x = -Math.PI / 4
  ahead.object.scale.set(2, 2, 2)
  frame(set, { revision: 11, sources: [ahead] })
  assert.equal(set.meets(box(0, -200), 0, grids[0]), true, '200 m ahead')
  assert.equal(set.meets(box(0, -141), 0, grids[0]), false, 'not where the pitch would put it')
  // Projected in 2D as the reference's `bProjectIn2D`: a shape's own height dropped — it stands at
  // its node's —, its axis turned by its yaw alone — one straight down heads the node's forward.
  const lifted = sourceAt(0, 7, 0, { shapes: [shape({ location: [0, 300, 0] })] })
  frame(set, { revision: 12, sources: [lifted] })
  assert.equal(set.others!.eyes[1], 7, "its node's height")
  const down = shape({ sector: true, sectorAngle: 90, axis: [0, -1, 0] })
  frame(set, { revision: 13, sources: [sourceAt(0, 0, 0, { shapes: [down] })] })
  assert.equal(set.meets(box(0, -50), 0, grids[0]), true, 'ahead')
  assert.equal(set.meets(box(0, 50), 0, grids[0]), false, 'behind')
})

test('a cell several sources wish ranks by their highest priority, then their least distance', () => {
  const { set } = setOf()
  const feed: PartitionFeed = { revision: 1, sources: [sourceAt(80, 0, 0, { priority: 10 })] }
  frame(set, feed)
  // Near the camera alone: the camera's priority; near both: the source's.
  const mine = set.ranked(box(-30), 0, 100, cell(), grids[0])
  const shared = set.ranked(box(40), 0, 100, cell(), grids[0])
  assert.equal(mine.source, 128)
  assert.equal(shared.source, 10)
  const order = loadsBefore(resolveWorldStreaming(), 'hashSet')
  assert.ok(order(shared, mine) < 0, 'the cell of the source of the higher priority first')
  // A loose cell's distance is the least of those of the sources that meet it.
  const alone = setOf()
  frame(alone.set, undefined)
  const fromCamera = alone.set.ranked(box(40), 0, 100, cell(), grids[0]).distance
  alone.camera.set([80, 0, 0], [0, 0, -1])
  const fromSource = alone.camera.ranked(box(40), 0, 100, cell()).distance
  assert.notEqual(fromCamera, fromSource)
  assert.equal(shared.distance, Math.min(fromCamera, fromSource))
})

test("a square cell several sources wish: the reference's merge of their weighted distances", () => {
  const { set, camera } = setOf({}, 'spatialHash')
  // A source of a lower priority than the camera's, nearer the cell.
  const feed: PartitionFeed = { revision: 1, sources: [sourceAt(50, 0, 0, { priority: 200 })] }
  frame(set, feed)
  camera.set([0, 0, 0], [0, 0, -1])
  const square = [40, 0, -10, 60, 1, 10]
  const merged = set.ranked(square, 0, 100, cell(), grids[0])
  const { distance: own, raw: ownRaw } = camera.ranked(square, 0, 100, cell())
  const twin = setOf({}, 'spatialHash').camera
  twin.set([50, 0, 0], [0, 0, -1])
  const { distance: theirs, raw: theirRaw } = twin.ranked(square, 0, 100, cell())
  assert.ok(theirs < own)
  // Weights 1 - 128/255 and 1 - 200/255: the highest priority's least distance — the camera's,
  // the nearer source weighing less — against the weighted mean, the less of both.
  const [w0, w1] = [1 - 128 / 255, 1 - 200 / 255]
  const weighted = (own * w0 + theirs * w1) / (w0 + w1)
  assert.ok(weighted < own)
  assert.ok(Math.abs(merged.distance - weighted) <= 1e-9 * weighted, `${merged.distance}`)
  assert.equal(merged.source, 128, 'the higher of both priorities')
  assert.equal(merged.raw, Math.min(ownRaw, theirRaw), 'the least squared distance breaks a tie')
})

test("a page's source moving within a quantum keeps the plan; past it, or the sources changed, stales it", () => {
  const { set } = setOf()
  const source = sourceAt(100, 0, 100)
  const feed: PartitionFeed = { revision: 1, sources: [source] }
  frame(set, feed)
  const first = set.moves
  // The squares are 4 m wide and the yaw steps 10°.
  source.object.position.set(101, 0, 102)
  frame(set, feed)
  assert.equal(set.moves, first, 'within its square')
  source.object.position.set(105, 0, 102)
  frame(set, feed)
  assert.equal(set.moves, first + 1, 'past it')
  source.object.rotation.y = 0.3
  frame(set, feed)
  assert.equal(set.moves, first + 2, 'turned past a step')
  // A revision that changed nothing of it moves nothing — another model's range written —; one of
  // its settings written, or a grid's range, stales the plan.
  feed.revision++
  frame(set, feed)
  assert.equal(set.moves, first + 2, 'a feed that moved nothing of its own')
  // Written in place, as a handle's member is.
  ;(source as { priority: number }).priority = 3
  feed.revision++
  frame(set, feed)
  assert.equal(set.moves, first + 4, 'its priority written: made again, posed anew')
  assert.equal(set.ranked(box(100, 100), 0, 100, cell(), grids[0]).source, 3)
  grids[1].range = 60
  feed.revision++
  frame(set, feed)
  grids[1].range = 50
  assert.equal(set.moves, first + 5, "a grid's range written")
  const before = set.revision
  source.object.position.set(150, 0, 102)
  frame(set, feed)
  assert.ok(
    set.revision > before,
    "what `meets` reads moved: the HLOD cells' wishes are measured again",
  )
})
