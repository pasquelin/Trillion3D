// A light's pose is kept once, per light, and says both things that read it (`pagedShadowLightPose`): whether
// the light moved lately (`writeMobility`, the bias) and whether its entry's pages are stale
// (`PagedShadowLightCache.updateLocal`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { PagedShadowLightCache } from './lightCache.ts'
import {
  pagedShadowLightPose,
  writeLightMobility,
  writeMobility,
  type PagedShadowLightMove,
} from '../../../lighting/shadows/pagedShadow/mapSettings.ts'

test('a light moved at the frame it is first asked and when its pose differs, and is kept by the light', () => {
  const moves = new Map<string, PagedShadowLightMove>()
  const first = pagedShadowLightPose(moves, 'lamp', [1, 2, 3], 10)
  assert.deepEqual([first.movedAt, first.pose], [10, [1, 2, 3]])
  const still = pagedShadowLightPose(moves, 'lamp', [1, 2, 3], 11)
  assert.deepEqual([still, still.movedAt], [first, 10], 'the same record')
  const moved = pagedShadowLightPose(moves, 'lamp', [1, 2, 4], 12)
  assert.deepEqual([moved.movedAt, moved.pose], [12, [1, 2, 4]])
  assert.equal(pagedShadowLightPose(moves, 'other', [1, 2, 4], 12).movedAt, 12, 'another light')
  // A second ask of the same frame (another view, a replan) still says it moved: `movedAt` is the frame.
  assert.equal(pagedShadowLightPose(moves, 'lamp', [1, 2, 4], 12).movedAt, 12)
})

test('the mobility falls from 1 to 0 over the active frames after the move', () => {
  const moves = new Map<string, PagedShadowLightMove>()
  const move = pagedShadowLightPose(moves, 'lamp', [0], 5)
  const terms = { mobility: NaN, screen: 0, bias: 0 }
  assert.deepEqual(
    [5, 6, 7, 9].map((frame) => (writeMobility(terms, move, frame, 4), terms.mobility)),
    [1, 0.75, 0.5, 0],
  )
  writeLightMobility(terms, moves, 'lamp', [0], 7, 4)
  assert.equal(terms.mobility, 0.5, 'the same ask, in one call')
  writeLightMobility(terms, moves, 'lamp', [1], 7, 4)
  assert.equal(terms.mobility, 1, 'moved: back to 1')
})

test('an entry is stale when its light moved or stopped being distant, not for a light that stands', () => {
  const entry = new PagedShadowLightCache('lamp', 6)
  // Its first frames: drawn uncached, then cached (a transition invalidates once).
  entry.updateLocal(true, false, false, false)
  entry.markRendered(1)
  entry.updateLocal(false, false, false, false)
  entry.markRendered(2)
  entry.updateLocal(false, false, false, false)
  assert.equal(entry.isInvalidated(), false, 'a light that stands keeps its pages')
  entry.updateLocal(true, false, false, false)
  assert.equal(entry.isInvalidated(), true, 'a light that moved')
  entry.markRendered(3)
  entry.updateLocal(false, true, false, false)
  assert.equal(entry.isInvalidated(), true, 'a light that became distant')
})
