// The cull's emit over a caster's tight box (`renderCullWgsl.ts`, `vsmRenderEmit`): the pages its
// skin's posed box lets its vertices reach. Every test the cull makes of a caster reads its box as
// before; a window none of whose pages its vertices may reach takes no record — none of its texels
// lies there —, the windows it keeps are the records the box alone gives, word for word (their first
// page, the raster's viewport, the same), and a page outside the reach keeps every mark but the drawn
// one, its layer's invalidation among them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/vsm/layout.fixture.ts'
import { vsmRenderCullWgsl } from './renderCullWgsl.ts'
import { vsmFeedbackWords } from './renderParamsWgsl.ts'
import { VSM_RENDER_COUNT_WORDS } from '../../../../lighting/shadows/vsm/bytes/renderBytes.ts'

/** A deforming caster's record word: its pages invalidated as it draws them (`vsmRecordDeforms`). */
const DEFORMS = 1 << 28
/** Its marks (`vsmRasterMarkBits`): the dynamic layer drawn, then stale after it. */
const DRAWN = 1,
  STALE_AFTER = 4

/** The cull that marks its pages (`vsmCullMarks`), its emit over a row of eight pages, a window of
 *  four: the records it takes and the marks each page takes, in order, and its feedback's counts. */
function emitRow(tight: number[], throttled = false) {
  const code = vsmRenderCullWgsl(SUNS_LAYOUT, throttled, true),
    C = wgslConstants(code)
  const records: number[][] = Array.from({ length: 8 }, () => [-1, -1, -1, -1])
  const marks: [number, number][] = []
  const counts = new Array(VSM_RENDER_COUNT_WORDS + vsmFeedbackWords(8)).fill(0)
  const run = shaderRun<{ vsmRenderEmit(...a: unknown[]): void }>(code, ['vsmRenderEmit'], {
    ...C,
    counts,
    records,
    params: { recordCapacity: 8 },
    vsmTableLevelOrigin: () => ({}),
    vsmTableEntryAt: (_origin: unknown, _mip: number, page: number[]) => page,
    vsmPageMarkWord: () => 0xffffffff,
    vsmTableEntryAtOffset: (page: number[]) => ({ page, thisLevelDrawable: true }),
    vsmMarkDrawnPage: (entry: { page: number[] }, bits: number) =>
      marks.push([entry.page[0], bits]),
  })
  run.vsmRenderEmit(9, DEFORMS, 0, { id: 3 }, 0, [0, 0, 7, 0], 0xffffffff, 4, tight)
  const feedback = counts.slice(VSM_RENDER_COUNT_WORDS, VSM_RENDER_COUNT_WORDS + 2)
  return { records: records.filter((r) => r[0] === 9), marks, feedback }
}

test('a window the tight box reaches keeps its record word for word, one it does not takes none', () => {
  const whole = emitRow([0, 0, 7, 0])
  assert.equal(whole.records.length, 2, 'the box alone: a record a window')
  // Pages 5 and 6 alone are within reach: the first window is none of the caster's.
  const tight = emitRow([5, 0, 6, 0])
  assert.deepEqual(tight.records, [whole.records[1]], 'the second window, its rect the box’s own')
  const none = emitRow([1, 1, 0, 0])
  assert.deepEqual(none.records, [], 'no page within reach: no record')
})

test('a page out of reach keeps its invalidation and every other mark, the drawn one alone left out', () => {
  const whole = emitRow([0, 0, 7, 0])
  assert.deepEqual(
    whole.marks,
    Array.from({ length: 8 }, (_, page) => [page, DRAWN | STALE_AFTER]),
  )
  const tight = emitRow([5, 0, 6, 0])
  assert.deepEqual(
    tight.marks,
    Array.from({ length: 8 }, (_, page) => [
      page,
      page === 5 || page === 6 ? DRAWN | STALE_AFTER : STALE_AFTER,
    ]),
  )
})

test('the throttle counts a caster once whether its windows are kept or not', () => {
  assert.deepEqual(emitRow([0, 0, 7, 0], true).feedback, [1, 0])
  assert.deepEqual(emitRow([5, 0, 6, 0], true).feedback, [1, 0])
  assert.deepEqual(emitRow([1, 1, 0, 0], true).feedback, [1, 0], 'no record, counted all the same')
})
