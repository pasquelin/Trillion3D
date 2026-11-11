// The allocation measure first: it sets the optimiser's flags before any step is compiled.
import { grown, SAMPLES } from '../../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { keepRadius } from '../../geometry/partition/reach.ts'
import { wantedNear, type Placed } from './tilePlace.ts'
import { scheduled } from './tileSchedule.fixture.ts'
import { cooked, place, tile } from './tiles.fixture.ts'

/** The former rule, the reference: how near tile `p` is wanted, `Infinity` for not wanted, each
 *  reach through a function the tile chose. */
const reached = (r: number) => r
function nearnessBefore(
  p: Placed,
  eye: ArrayLike<number>,
  range: number,
  movers: number[],
  count: number,
) {
  const reach = p.id >= 0 ? keepRadius : reached
  for (let m = 0; m < count; m += 4)
    if (boxPointDistance(p.box, 0, movers[m], movers[m + 1], movers[m + 2]) <= reach(movers[m + 3]))
      return 0
  const near = boxPointDistance(p.box, 0, eye[0], eye[1], eye[2])
  return near <= reach(range) ? near : Infinity
}

const placement = (id: number, box: number[]) =>
  ({ id, box: Float64Array.from(box), near: -1 }) as unknown as Placed

test('a placement is wanted, as near, as the former rule decided; its own nearness left to its caller', () => {
  const random = mulberry32(1570),
    span = (a: number, b: number) => a + (b - a) * random()
  // Edges: a box with a NaN, a point inside a box, an infinite or a zero range, no mover, a box at
  // an infinite distance under an infinite range (the fifth, as the fifth range is).
  const boxes = [
    [0, 0, 0, 1, 1, 1],
    [NaN, 0, 0, 1, 1, 1],
    [-5, -5, -5, 5, 5, 5],
    [1e200, 0, 0, 1e200, 0, 0],
    [Infinity, 0, 0, Infinity, 1, 1],
  ]
  for (let i = 0; i < 4000; i++) {
    const x = span(-60, 60),
      z = span(-60, 60)
    boxes.push([x, span(-2, 2), z, x + span(0, 8), span(2, 6), z + span(0, 8)])
  }
  const ranges = [0, 10, 40, 1e9, Infinity, NaN],
    near = new Float64Array(1)
  for (let i = 0; i < boxes.length; i++) {
    const movers = [span(-50, 50), 0, span(-50, 50), span(0, 20), span(-50, 50), 1, 3, span(0, 5)]
    const eye = [span(-40, 40), span(0, 5), span(-40, 40)],
      range = ranges[i % ranges.length],
      count = (i % 3) * 4
    // A body's id 0 is resident: kept by the keep sphere as any other.
    for (const id of [-1, 0, 3]) {
      const before = nearnessBefore(placement(id, boxes[i]), eye, range, movers, count)
      const p = placement(id, boxes[i])
      near[0] = -2
      const wanted = wantedNear(p, eye, range, movers, count, near)
      assert.equal(wanted, before !== Infinity, `wanted ${i} ${id}`)
      assert.ok(Object.is(near[0], wanted ? before : -2), `near ${i} ${id}: ${near[0]} / ${before}`)
      assert.equal(p.near, -1, 'the placement is its caller’s to write')
    }
  }
})

test('the nearness of a thousand placements a frame boxes no number', () => {
  const random = mulberry32(7)
  const placed = Array.from({ length: 1000 }, (_, i) => {
    const x = random() * 100 - 50,
      z = random() * 100 - 50
    return placement(i % 3 ? 5 : -1, [x, 0, z, x + 3, 2, z + 3])
  })
  // Two movers, one inside a box: the far branch of the length rule taken too.
  const movers = [1.5, 0.5, 1.5, 4.25, -20.5, 1, 7.75, 6.5],
    eye = Float64Array.of(2.5, 1.5, -3.5)
  placed[0].box.set([1, 0, 1, 2, 1, 2])
  const near = new Float64Array(1)
  let k = 0,
    wanted = 0
  const bytes = grown(() => {
    if (wantedNear(placed[k], eye, 30.5, movers, 8, near)) wanted++
    k = (k + 1) % placed.length
  }, [wantedNear, boxPointDistance, length3, keepRadius])
  assert.ok(wanted > 0)
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} placements`)
})

test('an update lists the placements it wants, their tiles sorted, making nothing', () => {
  // Four tiles, each placed thrice: the update sorts them.
  const tiles = { kind: 'mesh', tiles: [tile(0), tile(3), tile(6), tile(9)] }
  const file = cooked(
    [tiles],
    [0, 1, 2].map((i) => place(i, { collider: 0 })),
  )
  const { schedule, opening, model } = scheduled(file)
  const openings = new Map([[model, opening]]),
    eye = [0, 0, 0]
  schedule.want(openings, eye, 100)
  assert.ok(schedule.listed > 0)
  const bytes = grown(() => schedule.want(openings, eye, 100))
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} updates`)
})
