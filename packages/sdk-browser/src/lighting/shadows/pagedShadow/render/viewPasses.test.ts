// The view passes (`renderViewPasses.ts`) group the frame's lights by the ids of their maps, whatever the
// order the lights come in: the ids lie by range (`mapIds.ts`), the plan's records keep the lights' order.
// The passes are the first `count` of a list never cut: a frame of fewer keeps the records past them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowViewPasses, type PagedShadowViewPasses } from './renderViewPasses.ts'
import type { PagedShadowViewLight } from '../mapViews.ts'

/** The first id and the maps of each of the frame's passes, read to their count. */
const spans = ({ list, count }: PagedShadowViewPasses) =>
  list.slice(0, count).map(({ first, maps }) => [first, maps])

// A sun of five levels, a full cube-mapped local light, then a distant one: the distant light's single
// page lies first, then the sun, then the local light.
const sun: PagedShadowViewLight = { kind: 'directional', count: 5, firstId: 1 }
const full: PagedShadowViewLight = { kind: 'point', count: 6, firstId: 6 }
const distant: PagedShadowViewLight = { kind: 'point', count: 1, firstId: 0 }

test('a pass spans the ids of its lights, whatever the order the lights are in', () => {
  const passes = pagedShadowViewPasses([sun, full, distant], Infinity)
  assert.deepEqual(spans(passes), [[0, 12]])
  assert.deepEqual([passes.maps, passes.mostMaps], [12, 12])
  // The same lights in the order of their ids give the same passes.
  assert.deepEqual(spans(pagedShadowViewPasses([distant, sun, full], Infinity)), [[0, 12]])
})

test('a pass is closed before the light that would take its ids past the limit, in the order of the ids', () => {
  // The distant light and the sun fill the first pass's six; the local light's six ids open the next.
  assert.deepEqual(spans(pagedShadowViewPasses([sun, full, distant], 7)), [
    [0, 6],
    [6, 6],
  ])
})

test('lights with no ids yet (the bound before the maps are set up) follow one another', () => {
  const passes = pagedShadowViewPasses(
    [
      { kind: 'directional', count: 5 },
      { kind: 'point', count: 6 },
    ],
    Infinity,
  )
  assert.deepEqual(spans(passes), [[0, 11]])
})

test('a frame of fewer passes counts them and keeps the list whole: the next frame of more takes the same records again', () => {
  const two = pagedShadowViewPasses([sun, full, distant], 7)
  const records = two.list.slice(0, two.count)
  const one = pagedShadowViewPasses([sun, full, distant], Infinity)
  assert.deepEqual([one.count, one.list.length, spans(one)], [1, 2, [[0, 12]]])
  const again = pagedShadowViewPasses([sun, full, distant], 7)
  assert.deepEqual(spans(again), [
    [0, 6],
    [6, 6],
  ])
  assert.ok(
    records.every((record, k) => again.list[k] === record),
    'the records of the passes taken again',
  )
})
