// The view the bounce's probes are traced for, judged against its own last image (`probeView.ts`): two still views drawn in turn are
// no move, so the probes' series closes and both hold (`tests/gpu/frame/held-frame-colour.gpu.ts`, the placed view beside the main one).
import test from 'node:test'
import assert from 'node:assert/strict'
import { probeViewChange, VIEW_MOVED, VIEW_TURNED } from './probeView.ts'

const from = (x: number, w = 1, heading = 0) => ({
  eye: new Float64Array([x, 2, 3]),
  viewPoint: new Float64Array([x, 2, 3, w]),
  viewProjection: new Float64Array(16).fill(heading),
})
const probeViewMoved = (...view: Parameters<typeof probeViewChange>) =>
  (probeViewChange(...view) & VIEW_MOVED) !== 0

// Mutant: one last view kept for all (`looked` keyed on no view), red at the second round of the two.
test('a view moves at its first image and where its eye does, never because another was drawn between', () => {
  const main = {},
    placed = {}
  assert.equal(probeViewMoved(main, from(0)), true, 'its first image')
  assert.equal(probeViewMoved(placed, from(9)), true, 'the other’s first')
  for (let image = 0; image < 3; image++) {
    assert.equal(probeViewMoved(main, from(0)), false, `main, image ${image}`)
    assert.equal(probeViewMoved(placed, from(9)), false, `placed, image ${image}`)
  }
  assert.equal(probeViewMoved(placed, from(9.5)), true, 'it moved')
  assert.equal(probeViewMoved(main, from(0)), false, 'the other stands')
  assert.equal(probeViewMoved(placed, from(9.5)), false, 'it stands again')
})

// Mutant: the view point left out, red: an orthographic view turned about its eye keeps the tiles of the old direction.
test('an orthographic view that turns about its eye is a move', () => {
  const view = {},
    turned = { ...from(0, 0), viewPoint: new Float64Array([0, 1, 0, 0]) }
  probeViewMoved(view, from(0, 0))
  assert.equal(probeViewMoved(view, turned), true)
  assert.equal(probeViewMoved(view, turned), false)
})

// Mutants: a turn said a move, red: every probe would be traced again at each image of a camera that looks round; a turn not said, red: the
// probes behind it would stay for good (`poolRest.test.ts`).
test('a view that turns about its eye is a turn, no move', () => {
  const view = {}
  assert.equal(probeViewChange(view, from(0)), VIEW_MOVED | VIEW_TURNED, 'its first image')
  assert.equal(probeViewChange(view, from(0, 1, 0.5)), VIEW_TURNED)
  assert.equal(probeViewChange(view, from(0, 1, 0.5)), 0)
})
