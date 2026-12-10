// Whether a pass still played the world's load (`loading.ts`): the main view's images of the panel's
// why windows within the pass, each once, read for the run-time fields built and the work that says
// the world loads (#1606). Mutants, each red: an image of another view counted; one past the pass
// counted; one read in two windows counted twice; a pass of fields built alone said not loading.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadingLine, loadingOf, type KeptWhy } from './loading.ts'

const image = (atMs: number, reasons: string[] = [], causes: string[] = [], role = 'main') => ({
  atMs,
  role,
  reasons,
  causes,
})

test('a pass loads while its main view names a field built or work that says the world loads', () => {
  const span = { fromAtMs: 100, toAtMs: 400 }
  const first: KeptWhy = {
    images: [
      image(50, ['fieldsBuilding']), // before the pass
      image(120, [], ['distanceFieldBuilt']),
      image(150, ['cutPending', 'texturesPending']),
      image(160, ['fieldsBuilding'], [], 'reflection'), // another view
    ],
  }
  const second: KeptWhy = {
    images: [image(150, ['cutPending']), image(300, ['residencyBusy']), image(400, ['cutPending'])],
  }
  const read = loadingOf([first, second], span)
  assert.deepEqual(read, {
    images: 3,
    reasons: { fieldsBuilding: 0, cutPending: 1, residencyBusy: 1 },
    fieldsBuilt: 1,
    loading: true,
  })
  assert.equal(
    loadingLine(3, read),
    '- pass 3: still loading: yes, fields built: 1 (images naming one, of 3; fieldsBuilding 0, cutPending 1, residencyBusy 1)',
  )
  const built = loadingOf([{ images: [image(200, [], ['distanceFieldBuilt'])] }], span)
  assert.equal(built.loading, true, 'a field built alone: still loading')
  const steady = loadingOf([{ images: [image(200, ['texturesPending'], ['viewMoved'])] }], span)
  assert.deepEqual([steady.loading, steady.fieldsBuilt], [false, 0], 'steady')
  assert.equal(
    loadingLine(1, loadingOf([], span)),
    '- pass 1: load unread (no why window of the main view)',
  )
})
