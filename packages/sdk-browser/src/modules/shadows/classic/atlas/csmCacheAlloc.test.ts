// A sun's classic cascades' caches are planned at each frame with nothing allocated
// (`planCascadeCaches`): kept still, scrolled, or drawn anew as the light turns. The drops are a
// record written again, a cascade's cache state one record, its static casters a map of the
// record's own with a generation a refresh moves on, the scroll's rectangles written in place and
// the casters walked by loops — where each frame emptied a set (a new table), made a state record,
// read the triples through a shared helper (boxing each double), walked the casters through
// closures, made the scroll's squares, overlap and rectangles, and each refresh made a set.
// Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made a frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { planCascadeCaches, type CascadeRecord, type CascadeRoots } from './csmCache.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'

const identity = Array.from(IDENTITY_MATRIX4)
const light = { direction: [0, 0, -1] as [number, number, number], rotation: identity }
const turned = { direction: [0, 1, 0] as [number, number, number], rotation: identity }
const settings = { enabled: true, overlapAreaThrottle: 0.75, maxExtraStaticSubjects: 5 }
const at = (x: number) => [
  { centre: [x, 0, 0] as [number, number, number], radius: 10, levelChanged: false },
]
// Small static casters about the middle: the cache holds them, a slide of a unit draws none again.
const boxes = Array.from({ length: 8 }, (_, k) => [k - 4, -1, -1, k - 3, 1, 1])
const objects = boxes.map(() => ({}))
const roots: CascadeRoots = {
  count: 8,
  objectAt: (r) => objects[r]!,
  staticBox: (r) => boxes[r],
}

test('a still, a scrolled and a turning sun’s cascades are planned with nothing allocated', () => {
  const still = at(0)
  const slid = at(1)
  const records: CascadeRecord[] = []
  assert.equal(planCascadeCaches(settings, records, still, light, roots).count, 1, 'drawn first')
  assert.equal(planCascadeCaches(settings, records, still, light, roots).count, 0, 'kept')
  assert.equal(planCascadeCaches(settings, records, slid, light, roots).count, 0, 'scrolled')
  assert.equal(records[0]!.extra, 0, 'the casters held')
  let other = 0
  const keep = grown(() => {
    if (planCascadeCaches(settings, records, still, light, roots).count !== 0) other++
  }, [planCascadeCaches])
  const scroll = grown(
    (i) => {
      const cascades = i & 1 ? still : slid
      if (planCascadeCaches(settings, records, cascades, light, roots).count !== 0) other++
    },
    [planCascadeCaches],
  )
  // Turned first, then back, at each call — counted by the run, as the harness calls it outside its
  // loops too (three calls to compile it), where an index's parity would plan one light twice.
  let turns = 0
  const turn = grown(() => {
    turns ^= 1
    if (planCascadeCaches(settings, records, still, turns ? turned : light, roots).count !== 1)
      other++
  }, [planCascadeCaches])
  assert.equal(other, 0, 'kept, scrolled, then drawn anew at every frame')
  assert.ok(keep < SAMPLES, `kept: ${keep} bytes over ${SAMPLES} frames`)
  assert.ok(scroll < SAMPLES, `scrolled: ${scroll} bytes over ${SAMPLES} frames`)
  assert.ok(turn < SAMPLES, `turning: ${turn} bytes over ${SAMPLES} frames`)
})
