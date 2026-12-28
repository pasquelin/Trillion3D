// A set kept while no light shadows (a frame at `shadowQuality` 0) writes what a frame of no map
// writes: it settles, counts nothing and holds no plan; a plan again waits for its counts again.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createPagedShadowViewSettles,
  notePagedShadowFrame,
  stampPagedShadowStats,
  pagedShadowArrived,
  pagedShadowUnsettled,
} from './pagedShadowSettle.ts'
import type { PagedShadowFramePlan } from '../../../modules/shadows/engine.ts'

/** One view's settle as the engine makes it (`createPagedShadowViewSettles`), and the settles that land
 *  its counts (`land`) and note its frames with no map (`idle`). */
function viewSettle() {
  const settles = createPagedShadowViewSettles(() => '')
  return { settles, settle: settles.current }
}

/** A settle whose last count read back says pages were drawn, after a cause at frame 3. */
function drawingSettle() {
  const { settles, settle } = viewSettle()
  settle.causeFrame = 3
  settle.landedFrame = 5
  settle.landedRendered = 2
  settle.frame = 5
  return { settles, settle }
}

test('a set with pages counted drawn is settled after an idle frame', () => {
  const { settles, settle } = drawingSettle()
  assert.ok(pagedShadowUnsettled(settle, true), 'the last count says pages were drawn')
  settles.idle(6)
  assert.ok(!pagedShadowUnsettled(settle, true))
  assert.equal(settle.landedRendered, 0)
  assert.equal(settle.landedFrame, 6)
})

test('a count copy stamped before the idle frame leaves the set settled when it lands', () => {
  const { settles, settle } = drawingSettle()
  const staging = {} as GPUBuffer
  stampPagedShadowStats(settle, staging, 5)
  settles.idle(6)
  settles.land(staging, 9)
  assert.ok(!pagedShadowUnsettled(settle, true), 'the older copy is ignored')
  assert.equal(settle.landedRendered, 0)
  assert.equal(settle.renderedTotal, 9, 'the pages it drew are still counted in the version')
})

test('a plan again after the idle frames waits for its counts again', () => {
  const { settles, settle } = drawingSettle()
  settles.idle(6)
  settle.causeFrame = 7
  assert.ok(pagedShadowUnsettled(settle, true), 'a cause after the last count')
})

test('without counters a set settles once the idle frames pass the frames a cause waits', () => {
  const { settles, settle } = drawingSettle()
  let frame = 5
  while (pagedShadowUnsettled(settle, false)) settles.idle(++frame)
  assert.equal(frame, 3 + 4, 'four frames after the cause at 3, not at the first idle frame')
})

/** A plan of one projection, its light cached or drawn uncached this frame (`uncached`). */
const planOf = (uncached = false) =>
  ({
    uncachedDrawn: uncached,
    overflow: false,
    projectionCount: 1,
  }) as unknown as PagedShadowFramePlan

test('casters that move invalidate pages every frame: the maps never settle, yet they arrive', () => {
  const { settles, settle } = viewSettle()
  const staging = {} as GPUBuffer
  notePagedShadowFrame(settle, 1, planOf(true), 0, 0, true)
  assert.ok(
    !pagedShadowArrived(settle, true),
    'no count read back since the light was drawn uncached',
  )
  for (let frame = 2; frame <= 6; frame++) {
    notePagedShadowFrame(settle, frame, planOf(), 3, 0, true)
    stampPagedShadowStats(settle, staging, frame)
    settles.land(staging, 4)
    assert.ok(
      pagedShadowUnsettled(settle, true),
      `frame ${frame}: pages drawn after an invalidation`,
    )
    assert.ok(
      pagedShadowArrived(settle, true),
      `frame ${frame}: a count read back after the light was drawn`,
    )
  }
})

test('see-through surfaces that owe their marks are a cause and no arrival: the view goes on until they are drawn', () => {
  const { settles, settle } = viewSettle()
  const staging = {} as GPUBuffer
  for (const [frame, owed] of [true, true, false].entries()) {
    notePagedShadowFrame(settle, frame + 1, { ...planOf(), layersOwed: owed }, 0, 0, true)
    stampPagedShadowStats(settle, staging, owed ? frame : frame + 1)
    settles.land(staging, 0)
    assert.equal(pagedShadowUnsettled(settle, true), owed, `frame ${frame + 1}`)
  }
})

test('a distant lamp owed its turn is a cause as an invalidation is, never an arrival: the maps wait for its turn, yet they arrive', () => {
  const { settles, settle } = viewSettle()
  const staging = {} as GPUBuffer
  const owed = { ...planOf(), distantOwed: true } as PagedShadowFramePlan
  notePagedShadowFrame(settle, 1, planOf(), 0, 0, true)
  for (let frame = 2; frame <= 4; frame++) {
    notePagedShadowFrame(settle, frame, owed, 0, 0, true)
    stampPagedShadowStats(settle, staging, frame - 1)
    settles.land(staging, 0)
    assert.ok(pagedShadowUnsettled(settle, true), `frame ${frame}: the lamp's turn still to come`)
    assert.ok(pagedShadowArrived(settle, true), `frame ${frame}: drawn as the image asks them`)
  }
  notePagedShadowFrame(settle, 5, planOf(), 0, 0, true)
  stampPagedShadowStats(settle, staging, 5)
  settles.land(staging, 0)
  assert.ok(!pagedShadowUnsettled(settle, true), 'its turn taken, a count after it draws no page')
})

test('the maps arrive again after a cause other than an invalidation: the bias moved, a raster skipped', () => {
  const { settles, settle } = viewSettle()
  const staging = {} as GPUBuffer
  notePagedShadowFrame(settle, 1, planOf(), 0, 0, true)
  stampPagedShadowStats(settle, staging, 1)
  settles.land(staging, 0)
  assert.ok(pagedShadowArrived(settle, true))
  notePagedShadowFrame(settle, 2, planOf(), 0, 1, true)
  assert.ok(!pagedShadowArrived(settle, true), 'the resolution bias moved')
  stampPagedShadowStats(settle, staging, 2)
  settles.land(staging, 5)
  assert.ok(pagedShadowArrived(settle, true))
  notePagedShadowFrame(settle, 3, planOf(), 0, 1, false)
  assert.ok(!pagedShadowArrived(settle, true), 'the raster was skipped')
})

test('without counters the maps arrive the frames a cause waits after the last cause other than an invalidation', () => {
  const { settle } = viewSettle()
  notePagedShadowFrame(settle, 1, planOf(true), 0, 0, true)
  let frame = 1
  while (!pagedShadowArrived(settle, false))
    notePagedShadowFrame(settle, ++frame, planOf(), 2, 0, true)
  assert.equal(frame, 1 + 4, 'four frames after the light was drawn uncached, whatever moved since')
})

test('the pages of maps drawn uncached, counted apart, are no cause: maps that keep nothing settle once a count lands, and the version still counts them', () => {
  const { settles, settle } = viewSettle()
  const copies: GPUBuffer[] = []
  // Maps that keep nothing (the cache off, a first-person clipmap): each frame draws them uncached,
  // whole, no cause of its plan (`markPagedShadowMapsRendered`), and counts their pages apart, each
  // count read back two frames late.
  for (let frame = 1; frame <= 6; frame++) {
    notePagedShadowFrame(settle, frame, planOf(), 0, 0, true)
    const copy = {} as GPUBuffer
    stampPagedShadowStats(settle, copy, frame)
    copies.push(copy)
    if (copies.length > 2) settles.land(copies.shift()!, 0, 4)
  }
  assert.ok(
    !pagedShadowUnsettled(settle, true),
    'a still view is held: what each frame drew it showed',
  )
  assert.ok(pagedShadowArrived(settle, true))
  assert.equal(settle.renderedTotal, 16, 'four counts of four pages: the version moves with them')
  // A map that keeps its pages draws some beside them: unsettled until a count says it drew none.
  for (const [frame, kept] of [
    [7, 2],
    [8, 0],
  ]) {
    const copy = {} as GPUBuffer
    notePagedShadowFrame(settle, frame, planOf(), 0, 0, true)
    stampPagedShadowStats(settle, copy, frame)
    settles.land(copy, kept, 4)
    assert.equal(
      pagedShadowUnsettled(settle, true),
      kept > 0,
      `frame ${frame}: ${kept} kept pages drawn`,
    )
  }
  assert.equal(settle.renderedTotal, 16 + 6 + 4)
  notePagedShadowFrame(settle, 9, planOf(), 0, 1, true)
  assert.ok(pagedShadowUnsettled(settle, true), 'the resolution bias moved: still a cause')
})
