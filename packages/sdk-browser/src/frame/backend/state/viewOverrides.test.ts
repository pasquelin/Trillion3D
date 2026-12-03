// The drawn view's diagnostic mode (`run.diagnostic`) is a plain field the view switch writes: the
// beauty in a view that asks it, the world's (`shownDiagnostic`) in every other; the world's write
// reaches it where the view drawn asks no beauty, and a view of the beauty takes it as it is left.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { DiagnosticMode } from '../../../../../sdk-core/src/diagnostic/views.ts'
import {
  BEAUTY_OVERRIDES,
  NO_OVERRIDES,
  followDrawnDiagnostic,
  showDiagnostic,
} from './viewOverrides.ts'

/** The modes of a run whose world shows `mode`. */
const runShowing = (mode: DiagnosticMode) => ({ diagnostic: mode, shownDiagnostic: mode })

test('a view of the beauty switched in draws the beauty; left, the world’s mode is drawn again', () => {
  const run = runShowing('wireframe')
  followDrawnDiagnostic(run, NO_OVERRIDES, BEAUTY_OVERRIDES)
  assert.equal(run.diagnostic, 'beauty', 'the capture’s view drawn as the scene is')
  assert.equal(run.shownDiagnostic, 'wireframe', 'the world’s mode untouched')
  followDrawnDiagnostic(run, BEAUTY_OVERRIDES, NO_OVERRIDES)
  assert.equal(run.diagnostic, 'wireframe', 'the main view drawn in the world’s mode')
})

test('the world’s mode set while the beauty is drawn stands for the view drawn after, the capture drawing the beauty to its end', () => {
  const run = runShowing('beauty')
  followDrawnDiagnostic(run, NO_OVERRIDES, BEAUTY_OVERRIDES)
  assert.equal(showDiagnostic(run, BEAUTY_OVERRIDES, 'xray'), true, 'the world’s write taken')
  assert.equal(run.diagnostic, 'beauty', 'the capture still draws the beauty')
  assert.equal(showDiagnostic(run, BEAUTY_OVERRIDES, 'xray'), false, 'written as it is')
  followDrawnDiagnostic(run, BEAUTY_OVERRIDES, NO_OVERRIDES)
  assert.equal(run.diagnostic, 'xray', 'the capture over: the mode the world set')
})

test('the world’s mode set while a view of no beauty is drawn is drawn at once', () => {
  const run = runShowing('beauty')
  assert.equal(showDiagnostic(run, NO_OVERRIDES, 'lighting'), true)
  assert.deepEqual(run, { diagnostic: 'lighting', shownDiagnostic: 'lighting' })
})
