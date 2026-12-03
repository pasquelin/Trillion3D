// The details window stands beside the panel, never over it: from the panel's far edge plus a
// margin to the opposite margin, the view's height less its margins, whichever corner the panel
// stands in; only a view too narrow for both lets it cover the panel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { detailsInset } from './place.ts'

test('beside a panel in a left corner, the window runs from its right edge to the right margin', () => {
  // A 1353 × 896 view, the panel 320 wide at the 12 px margin.
  const inset = detailsInset([1353, 896], { left: 12, right: 332 }, 'bottom-left')
  assert.deepEqual(inset, { top: 12, right: 12, bottom: 12, left: 344 })
  assert.equal(1353 - inset.left - inset.right, 997, 'the rest of the view is the window')
})

test('beside a panel in a right corner, the window runs from the left margin to its left edge', () => {
  const inset = detailsInset([1353, 896], { left: 1021, right: 1341 }, 'top-right')
  assert.deepEqual(inset, { top: 12, right: 344, bottom: 12, left: 12 })
})

test('on a view too narrow for both, or before the panel is laid out, the window takes the view', () => {
  const narrow = detailsInset([700, 500], { left: 12, right: 332 }, 'bottom-left')
  assert.deepEqual(narrow, { top: 12, right: 12, bottom: 12, left: 12 }, 'it covers the panel')
  const unlaid = detailsInset([1353, 896], { left: 0, right: 0 }, 'bottom-left')
  assert.deepEqual(unlaid, { top: 12, right: 12, bottom: 12, left: 12 })
})
