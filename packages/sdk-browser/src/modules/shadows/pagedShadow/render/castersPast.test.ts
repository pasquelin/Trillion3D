// The descent of the shadow views lists the pages of a frame in a room: what it asks past it has no
// shadow, and the overflow says so (`PAGED_SHADOW_OVERFLOW_LISTED_PAGES`), as it does of the
// casters past theirs. Run as the shader writes it, close of the descent then close of the casters.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import {
  PAGED_SHADOW_CASTERS_FOUND,
  PAGED_SHADOW_OVERFLOW_LISTED_PAGES,
  PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_RENDER_COUNT_WORDS } from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { PagedShadowOverflowLog } from '../overflowLog.ts'
import { PAGED_SHADOW_DESCENT_ENTRY, pagedShadowDescentWgsl } from '../traversal/traversalWgsl.ts'
import { pagedShadowRenderCastersDoneWgsl } from './renderCandidatesWgsl.ts'

const DESCENT = pagedShadowDescentWgsl(SUNS_LAYOUT)
const DONE = pagedShadowRenderCastersDoneWgsl()

/** The overflow flags of a frame whose views ask `asked` pages of a room of `room`, `found` of them
 *  casters. */
function flagsOf(asked: number, room: number, found: number) {
  const { close } = PAGED_SHADOW_DESCENT_ENTRY
  const work = new Array<number>(4096).fill(0),
    counts = new Array<number>(PAGED_SHADOW_RENDER_COUNT_WORDS).fill(0),
    stats = new Array<number>(PAGED_SHADOW_CASTERS_FOUND + 1).fill(0)
  const cutView = { candCap: room, listCap: 0, nodeBudget: 8 }
  const scope = {
    ...{ work, counts, cutView, out: { pages: new Array<number>(4096).fill(0) } },
    ...{ clusterTotalWord: () => 1, candCounter: () => 2, candFirstWord: () => 3 },
    nodeTotalWord: () => 4,
  }
  work[1] = asked
  work[2] = Math.min(asked, room)
  counts[0] = found
  shaderRun<Record<string, () => void>>(DESCENT, [close], {
    ...wgslConstants(DESCENT),
    ...scope,
  })[close]()
  shaderRun<{ pagedShadowRenderCastersHeld(): number }>(DONE, ['pagedShadowRenderCastersHeld'], {
    ...wgslConstants(DONE),
    ...{ counts, pagedShadowStats: stats, params: { casterCap: 1000 } },
  }).pagedShadowRenderCastersHeld()
  return stats.reduce((all, word, k) => (k === PAGED_SHADOW_CASTERS_FOUND ? all : all | word), 0)
}

test('the pages the descent asks past its room raise an overflow of their own, said while the casters’ room holds', () => {
  assert.equal(flagsOf(100, 100, 40), 0)
  assert.equal(flagsOf(101, 100, 40), PAGED_SHADOW_OVERFLOW_LISTED_PAGES)
  assert.equal(flagsOf(100, 100, 1001), PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES)
  // The feedback forgets the casters' overflow while their room may grow (`landPoolFeedback`).
  assert.equal(PAGED_SHADOW_OVERFLOW_LISTED_PAGES & PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES, 0)
  const log = new PagedShadowOverflowLog()
  log.note(PAGED_SHADOW_OVERFLOW_LISTED_PAGES, 1, 0)
  const said: string[] = []
  log.drain((line) => said.push(line))
  assert.match(said.join(), /list of clusters overflowed/)
})
