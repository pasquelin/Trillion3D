// Whether a pass still played the world's load (`loading.ts`): the main view's images of the panel's
// why windows within the pass, read for the run-time fields built and the work that says the world
// loads (#1606). Mutants, each red: one image past the pass counted; a pass of fields built alone
// said not loading; a pass of no main-view image given figures of zero; a window detailing fewer
// images than it recorded not said partial; no window read told as none in the pass.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadingLine, loadingOf, type KeptWhy } from './loading.ts'

const image = (atMs: number, reasons: string[] = [], causes: string[] = []) => ({
  atMs,
  reasons,
  causes,
})
/** A why window of `images`, every one of the images it recorded detailed. */
const window = (...images: ReturnType<typeof image>[]): KeptWhy => ({
  images,
  recorded: images.length,
  detailed: images.length,
})
const span = { fromAtMs: 100, toAtMs: 400 }

test('a pass loads while its main view names a field built or work that says the world loads', () => {
  const first = window(
    image(50, ['fieldsBuilding']), // before the pass
    image(120, [], ['distanceFieldBuilt']),
    image(150, ['cutPending', 'texturesPending']),
  )
  const second = window(image(300, ['residencyBusy']), image(400, ['cutPending'])) // 400: past it
  const read = loadingOf([first, second], span)
  assert.deepEqual(read, {
    images: 3,
    reasons: { fieldsBuilding: 0, cutPending: 1, residencyBusy: 1 },
    fieldsBuilt: 1,
    loading: true,
    partial: null,
  })
  assert.equal(
    loadingLine(3, read, 2),
    '- pass 3: still loading: yes, fields built: 1 (images naming one, of 3; fieldsBuilding 0, cutPending 1, residencyBusy 1)',
  )
  const built = loadingOf([window(image(200, [], ['distanceFieldBuilt']))], span)
  assert.equal(built?.loading, true, 'a field built alone: still loading')
  const steady = loadingOf([window(image(200, ['texturesPending'], ['viewMoved']))], span)
  assert.deepEqual([steady?.loading, steady?.fieldsBuilt], [false, 0], 'steady')
})

test('no main-view image in the pass is no figure, told apart from no window read at all', () => {
  const outside = loadingOf([window(image(50, ['cutPending']))], span)
  assert.equal(outside, null)
  assert.equal(
    loadingLine(1, outside, 1),
    '- pass 1: load unread (1 why windows, no main-view image in the pass)',
  )
  assert.equal(loadingLine(1, loadingOf([], span), 0), '- pass 1: load unread (no why window read)')
})

test('a window that details fewer images than it recorded makes the reading partial, said so', () => {
  const cut = { ...window(image(200, ['cutPending'])), recorded: 900, detailed: 512 }
  const read = loadingOf([cut], span)
  assert.deepEqual(read?.partial, { detailed: 512, recorded: 900 })
  assert.match(loadingLine(2, read, 1), /; partial: 512 of 900 images detailed\)$/)
})
