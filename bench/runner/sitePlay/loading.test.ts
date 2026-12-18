// Whether a pass still played the world's load (`loading.ts`): the main view's images of the panel's
// why windows within the pass, read for the run-time fields built and the work that says the world
// loads (#1606), and how the play keeps a window (`keptWhy`). Mutants, each red: one image past the
// pass counted; a pass of fields built alone said not loading; a pass of no main-view image given a
// figure; a window detailing fewer images than it recorded, or one skipped, not said partial where
// those images fall in the pass, or said so where they fall outside it, or all of them counted
// where only a share of their time falls in it; a window wholly outside the pass counted; no window read told as none in the pass; a window kept with another view's images,
// or without its count of images recorded or detailed.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WhyViewRole } from '../../../packages/sdk-browser/src/diagnostic/why/types.ts'
import { keptWhy, loadingLine, loadingOf, type KeptWhy } from './loading.ts'

const image = (atMs: number, reasons: string[] = [], causes: string[] = []) => ({
  atMs,
  reasons,
  causes,
})
/** A why window of `images` numbered from `from`, every one of the images it recorded detailed:
 *  the main view's, and its detailed images of every view from `firstAtMs` (the first of them by
 *  default). */
const window = (from: number, images: ReturnType<typeof image>[], firstAtMs?: number): KeptWhy => ({
  images,
  frames: { from, to: from + images.length - 1 },
  detailed: images.length,
  detailedAtMs: { from: firstAtMs ?? images[0].atMs, to: images.at(-1)!.atMs },
})
const span = { fromAtMs: 100, toAtMs: 400 }

test('a pass loads while its main view names a field built or work that says the world loads', () => {
  const first = window(0, [
    image(50, ['fieldsBuilding']), // before the pass
    image(120, [], ['distanceFieldBuilt']),
    image(150, ['cutPending', 'texturesPending']),
  ])
  const second = window(3, [image(300, ['residencyBusy']), image(400, ['cutPending'])]) // 400: past
  const read = loadingOf([first, second], span)
  assert.deepEqual(read, {
    windows: 2,
    images: 3,
    reasons: { fieldsBuilding: 0, cutPending: 1, residencyBusy: 1 },
    fieldsBuilt: 1,
    loading: true,
    partial: null,
  })
  assert.equal(
    loadingLine(3, read),
    '- pass 3: still loading: yes, fields built: 1 (images naming one, of 3; fieldsBuilding 0, cutPending 1, residencyBusy 1)',
  )
  const built = loadingOf([window(0, [image(200, [], ['distanceFieldBuilt'])])], span)
  assert.equal(built.loading, true, 'a field built alone: still loading')
  const steady = loadingOf([window(0, [image(200, ['texturesPending'], ['viewMoved'])])], span)
  assert.deepEqual([steady.loading, steady.fieldsBuilt], [false, 0], 'steady')
})

test('only the windows that reach the pass are counted; none of the main view in it is no figure, told apart from none read', () => {
  const before = window(0, [image(50, ['cutPending'])]),
    after = window(1, [image(450, ['cutPending'])], 420)
  assert.equal(loadingOf([before, after], span).windows, 0, 'none of them over the pass')
  assert.equal(
    loadingLine(1, loadingOf([before], span)),
    '- pass 1: load unread (no why window read over the pass)',
  )
  // Its other views drew in the pass; its main view, before it.
  const reaching = {
    ...window(1, [image(80, ['cutPending'])], 80),
    detailedAtMs: { from: 80, to: 200 },
  }
  const one = loadingOf([before, reaching], span)
  assert.deepEqual([one.windows, one.images], [1, 0])
  assert.equal(
    loadingLine(1, one),
    '- pass 1: load unread (1 why window, no main-view image in the pass)',
  )
  const two = loadingOf([reaching, { ...reaching, frames: { from: 2, to: 2 } }], span)
  assert.match(loadingLine(1, two), /\(2 why windows, no main-view image in the pass\)$/)
})

test('images a window recorded and did not detail make the reading partial only where they fall in the pass', () => {
  // 900 recorded, the last 512 detailed: the 388 before them fall before its first detailed one.
  const cut = (firstAtMs: number): KeptWhy => ({
    ...window(0, [image(firstAtMs + 10, ['cutPending'])], firstAtMs),
    frames: { from: 0, to: 899 },
    detailed: 512,
  })
  const inside = loadingOf([cut(200)], span)
  assert.deepEqual(inside.partial, { undetailed: 388, skipped: 0 })
  assert.match(loadingLine(2, inside), /; partial: 388 images undetailed, 0 skipped\)$/)
  assert.equal(loadingOf([cut(50)], span).partial, null, 'all of them before the pass')
  const later = window(900, [image(150)])
  assert.equal(loadingOf([cut(50), later], span).partial, null, 'the window before it ends first')
})

test('a window that lands after the pass counts only the share of its unread images drawn in it, by time', () => {
  // The window before ends at 300, in the pass; this one's 388 undetailed images are drawn from
  // then to its first detailed one at 1300: a tenth of that time falls in the pass (300 to 400).
  const before = window(0, [image(300)])
  const landed: KeptWhy = {
    ...window(1, [image(1310)], 1300),
    frames: { from: 1, to: 900 },
    detailed: 512,
  }
  const read = loadingOf([before, landed], span)
  assert.deepEqual(read.partial, { undetailed: 39, skipped: 0 }, 'a tenth of 388, rounded up')
  const after: KeptWhy = { ...landed, frames: { from: 2, to: 901 } }
  const past = loadingOf([window(0, [image(450)]), after], span)
  assert.deepEqual([past.windows, past.partial], [0, null], 'its unread images all after the pass')
})

test('a window skipped between two read makes the reading partial where its images fall in the pass, said before no image', () => {
  const first = window(0, [image(50)]),
    // Windows 1 to 9 never read: their images fall between the first's last (50) and its first
    // (380), 8 of them (rounded up) after the pass began at 100; its main view's after the pass.
    gap = window(10, [image(410)], 380)
  const read = loadingOf([first, gap], span)
  assert.deepEqual([read.images, read.partial], [0, { undetailed: 0, skipped: 8 }])
  assert.equal(
    loadingLine(4, read),
    '- pass 4: load unread (1 why window, no main-view image in the pass; partial: 0 images undetailed, 8 skipped)',
  )
  assert.equal(
    loadingOf([window(0, [image(50)]), window(2, [image(420)], 410)], {
      fromAtMs: 0,
      toAtMs: 40,
    }).partial,
    null,
    'the skipped images fall after the pass',
  )
})

test('the play keeps of a why window its main view’s images, three fields each, its images recorded and how many of them it details, and when', () => {
  const shown = (atMs: number, role: WhyViewRole) => ({
    atMs,
    role,
    reasons: ['cutPending'],
    causes: ['viewMoved'],
    verdict: 'drawn',
  })
  // As the page runs it: its text alone, no name of its module read.
  const inPage = new Function(`return ${keptWhy}`)() as typeof keptWhy
  const kept = inPage({
    frames: { from: 7, to: 906 },
    images: [shown(10, 'pageView'), shown(12, 'main'), shown(30, 'planarReflection')],
  })
  assert.deepEqual(kept, {
    images: [{ atMs: 12, reasons: ['cutPending'], causes: ['viewMoved'] }],
    frames: { from: 7, to: 906 },
    detailed: 3,
    detailedAtMs: { from: 10, to: 30 },
  })
  assert.deepEqual(inPage({ frames: null, images: [] }), {
    images: [],
    frames: null,
    detailed: 0,
    detailedAtMs: null,
  })
})
