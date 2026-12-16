import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  SEEN_RENEWAL,
  planCascadeCaches,
  type CascadeDrops,
  type CascadeRecord,
  type CascadeRoots,
} from './csmCache.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'

const identity = Array.from(IDENTITY_MATRIX4)
const light = { direction: [0, 0, -1] as [number, number, number], rotation: identity }
const settings = { enabled: true, overlapAreaThrottle: 0.75, maxExtraStaticSubjects: 5 }
const none: CascadeRoots = { count: 0, objectAt: () => ({}), staticBox: () => undefined }
/** The cascades a plan drops, by their index. */
const dropped = (drops: CascadeDrops) => drops.ranks.slice(0, drops.count)
const at = (x: number, levelChanged = false) => [
  { centre: [x, 0, 0] as [number, number, number], radius: 10, levelChanged },
]

test('the first frame draws the cache, a still one keeps it, a small slide scrolls it, a large one draws it again', () => {
  const records: CascadeRecord[] = []
  assert.deepEqual(dropped(planCascadeCaches(settings, records, at(0), light, none)), [0])
  assert.deepEqual(dropped(planCascadeCaches(settings, records, at(0), light, none)), [])
  assert.deepEqual(dropped(planCascadeCaches(settings, records, at(2), light, none)), [])
  assert.equal(records[0]!.centre[0], 0)
  assert.deepEqual(dropped(planCascadeCaches(settings, records, at(9), light, none)), [0])
  assert.equal(records[0]!.centre[0], 9)
})

test('a turned light or a changed level draws the cascade’s cache again, the cascade named by its index', () => {
  const records: CascadeRecord[] = []
  planCascadeCaches(settings, records, at(0), light, none)
  const turned = { ...light, direction: [0, 1, 0] as [number, number, number] }
  assert.deepEqual(dropped(planCascadeCaches(settings, records, at(0), turned, none)), [0])
  assert.deepEqual(dropped(planCascadeCaches(settings, records, at(0, true), turned, none)), [0])
})

test('too many static casters drawn again in the strips draw the cache again the next frame', () => {
  const boxes = Array.from({ length: 8 }, () => [9, -1, -1, 12, 1, 1])
  const objects = boxes.map(() => ({}))
  const roots: CascadeRoots = {
    count: 8,
    objectAt: (r) => objects[r]!,
    staticBox: (r) => boxes[r],
  }
  const records: CascadeRecord[] = []
  planCascadeCaches(settings, records, at(0), light, roots)
  planCascadeCaches(settings, records, at(1), light, roots)
  assert.equal(records[0]!.extra, 8)
  assert.deepEqual(dropped(planCascadeCaches(settings, records, at(1.5), light, roots)), [0])
})

test('a cascade’s map of casters is made anew once every `SEEN_RENEWAL` refreshes: the casters it no longer covers let go, those it covers held', () => {
  // Four small casters about x = 0, four about x = 1000.
  const boxes = Array.from({ length: 8 }, (_, k) => {
    const x = (k < 4 ? 0 : 1000) + (k % 4) - 2
    return [x, -1, -1, x + 1, 1, 1]
  })
  const objects = boxes.map(() => ({}))
  const roots: CascadeRoots = {
    count: 8,
    objectAt: (r) => objects[r]!,
    staticBox: (r) => boxes[r],
  }
  const turned = { ...light, direction: [0, 1, 0] as [number, number, number] }
  const records: CascadeRecord[] = []
  planCascadeCaches(settings, records, at(0), light, roots)
  // Drawn again a world away: the casters about 0 are no longer covered, their entries left in the map.
  planCascadeCaches(settings, records, at(1000), light, roots)
  const record = records[0]!
  const first = record.seen
  // Each call turns the light, which draws the cache again: a generation on.
  let lit = light
  const refresh = () => {
    lit = lit === light ? turned : light
    planCascadeCaches(settings, records, at(1000), lit, roots)
  }
  while (record.generation < SEEN_RENEWAL - 1) refresh()
  assert.equal(record.seen, first, 'the map kept until its renewal')
  assert.ok(record.seen.has(objects[0]!), 'a caster no longer covered held until then')
  refresh()
  assert.equal(record.generation, SEEN_RENEWAL)
  assert.notEqual(record.seen, first, 'the map made anew')
  assert.ok(!record.seen.has(objects[0]!), 'a caster no longer covered let go')
  // The cache answers as before: a small slide scrolls it, its casters held, none drawn again.
  assert.deepEqual(dropped(planCascadeCaches(settings, records, at(1001), lit, roots)), [])
  assert.equal(record.extra, 0)
})
