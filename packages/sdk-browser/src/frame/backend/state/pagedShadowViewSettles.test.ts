// Each view reads the settle of its own plans (`createPagedShadowViewSettles`): a page view that moves, or a
// capture drawn aside, draws pages for its own image and keeps its own settle unsettled, while the
// main view, held at rest, stays settled and draws nothing. Red at the base: one settle for every
// view, so the main view was drawn again, eleven images with no cause of its own, each time another
// view moved or a capture was drawn (the rest grid's rows, `shadowsPending`). The pool's resolution
// bias and a frame with no map reach every view; a count lands in the settle of the view that
// stamped it, its pages in every view's version; the engine's views drawn for the main image note in
// the main view's settle (`settleKeyOf`).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createPagedShadowViewSettles,
  notePagedShadowFrame,
  settleKeyOf,
  stampPagedShadowStats,
  pagedShadowUnsettled,
} from './pagedShadowSettle.ts'
import { VIEW_ROLE } from '../../../diagnostic/why/names.ts'
import type { PagedShadowFramePlan } from '../../../modules/shadows/engine.ts'

/** A plan with maps, none drawn uncached, no distant light owed. */
const PLAN = {
  ...{ uncachedDrawn: false, distantOwed: false, overflow: false, projectionCount: 1 },
} as PagedShadowFramePlan

test("a view reads its own settle: another view that moves, or a capture drawn aside, leaves a view held at rest settled; the pool's bias and a frame with no map reach both", () => {
  let drawn = ''
  const settles = createPagedShadowViewSettles(() => drawn)
  const of = (view: string) => ((drawn = view), settles.current)
  /** A frame of `view` numbered `frame`, its plan noting `invalidations`, its count landed at once
   *  with `pages` drawn. */
  const frame = (view: string, at: number, pages: number, invalidations = 0) => {
    const settle = of(view),
      copy = {} as GPUBuffer
    notePagedShadowFrame(settle, at, PLAN, invalidations, 0, true)
    stampPagedShadowStats(settle, copy, at)
    settles.land(copy, pages)
  }
  const unsettled = (...views: string[]) =>
    views.map((view) => pagedShadowUnsettled(of(view), true))
  // The main view draws its maps and rests; the page view does too.
  frame('', 1, 3)
  frame('view1', 2, 4)
  frame('', 3, 0)
  frame('view1', 4, 0)
  assert.deepEqual(unsettled('', 'view1'), [false, false], 'both rest')
  // The page view moves for four frames, drawing pages of its own: the main view stays settled.
  for (let at = 5; at <= 8; at++) frame('view1', at, 5, 2)
  assert.deepEqual(unsettled('', 'view1'), [false, true], 'the main view, held, is not drawn')
  assert.equal(of('').renderedTotal, 27, 'its version counts every page the maps took')
  frame('view1', 9, 0)
  assert.deepEqual(unsettled('', 'view1'), [false, false], 'the page view rests again')
  // The pool's feedback moves the bias every view draws at: both are drawn again.
  settles.noteBias(1)
  assert.deepEqual(unsettled('', 'view1'), [true, true])
  settles.idle(10)
  assert.deepEqual(unsettled('', 'view1'), [false, false], 'a frame with no map settles both')
  // A capture's view drawn aside, then released: its settle leaves with it.
  frame('view2', 11, 6, 1)
  assert.deepEqual(unsettled('', 'view2'), [false, true])
  settles.drop('view2')
  assert.equal(of('view2').renderedTotal, 0, 'a view drawn again later starts a settle anew')
})

test("the engine's views drawn for the main image note in the main view's settle; a page view and a capture in their own", () => {
  const keys = [
    { role: VIEW_ROLE.main, id: '' },
    { role: VIEW_ROLE.pageView, id: 'view1' },
    { role: VIEW_ROLE.planarReflection, id: 'view2' },
    { role: VIEW_ROLE.markedDepth, id: 'view3' },
    { role: VIEW_ROLE.skyFace, id: 'view4' },
    { role: VIEW_ROLE.aside, id: 'view5' },
  ].map(settleKeyOf)
  assert.deepEqual(keys, ['', 'view1', '', '', '', 'view5'])
})
