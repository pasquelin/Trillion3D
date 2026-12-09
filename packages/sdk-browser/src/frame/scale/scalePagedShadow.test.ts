// The shadow raster's time budget is one more budget of the render scale's heuristic
// (`dynamicResolution.ts`, `shadowDynamicResolutionTimeBudgetMs`): its fraction, 1 to 0, is fitted to the
// GPU time of the shadow raster's passes, `observe`'s fifth argument; the shadows throttle their maps by
// what it gives up (`modules/shadows/pagedShadow/throttle.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { assertLeftOutThenMost, budgetedImages } from './scaleFit.fixture.ts'
import type { ScaleControl } from './scaleControl.ts'

/** The shadow raster's budget 4 ms, asked of an 'auto' control (`budgetedImages`). */
const askShadow = (control: ScaleControl) => void control.pagedShadow.ask(4)
const budgeted = () => budgetedImages('pagedShadow', askShadow)

test('the shadow raster’s fraction moves as the edge scale does, on a linear model, from 0 to 1', () => {
  const { control, image } = budgeted(),
    pagedShadow = Array.from({ length: 18 }, () => image(8))
  assert.deepEqual(
    pagedShadow.slice(0, 8),
    Array(8).fill(1),
    'the first time ignored, then 8 images',
  )
  // The budget less its 5 %, over the time, times the fraction in force.
  assert.ok(Math.abs(pagedShadow[8] - 3.8 / 8) < 1e-12, `${pagedShadow[8]}`)
  assert.equal(pagedShadow[15], pagedShadow[8], 'and no other change for 8 images')
  assert.ok(pagedShadow[17] < pagedShadow[8], 'lower again')
  assert.equal(control.wanted(), 1, 'the render scale, on its own budget, stays whole')
  assert.equal(control.pagedShadow.ask(0), 1, 'a budget of 0 or less: none, what it learnt kept')
  assert.equal(control.pagedShadow.ask(4), pagedShadow[17])
  assert.equal(
    image(8, 1, false),
    pagedShadow[17],
    'an image off the controller’s scale is not recorded',
  )
})

test('a budget not named fits nothing, a time of no timing is left out, a time of 0 asks for the most', () => {
  const none = budgeted()
  none.control.pagedShadow.ask(0)
  for (let i = 0; i < 12; i++) assert.equal(none.image(8), 1, 'no budget: the fraction stays 1')
  assertLeftOutThenMost('pagedShadow', askShadow, 8)
})

test('whatever the time, a fraction stays within the range any budget keeps: 0.01 at the least', () => {
  const { control, image } = budgeted()
  for (let i = 0; i < 60; i++) image(1e6)
  assert.equal(
    control.pagedShadow.now,
    0.01,
    'never 0: a time of 0 after it is not 0 times infinity',
  )
  for (let i = 0; i < 60; i++) image(0)
  assert.equal(control.pagedShadow.now, 1)
})

test('the history is forgotten with the render scale’s: the fraction is back at 1', () => {
  const { control, image } = budgeted()
  for (let i = 0; i < 9; i++) image(8)
  assert.ok(control.pagedShadow.now < 1)
  control.set({ min: 0.5, max: 1 })
  assert.equal(control.pagedShadow.now, 1)
})
