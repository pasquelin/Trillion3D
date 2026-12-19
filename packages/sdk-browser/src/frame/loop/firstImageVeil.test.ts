// The first image waits for the view ahead to load by default; with `loadingVeil` off
// (`world.loading`), each image is shown as it is drawn, the world filling in on screen, and none is
// withheld after it either (#1677). Mutants, each red: the switch never read (withheld while the view
// loads); the slow streaming's gate kept unveiled (withheld again after the first image).
import test from 'node:test'
import assert from 'node:assert/strict'
import { followFirstImage } from './firstImage.ts'
import { settledRt } from './hold.fixture.ts'

/** A runtime whose view is loading while `arriving` says so, its frame clock and opening watched. */
function loadingRt(veil?: boolean) {
  const rt = settledRt()
  const arriving = { now: true }
  Object.assign(rt.run, { initialLoad: true, imageWithheld: true })
  const clock: string[] = []
  Object.assign(rt, {
    clock: { narrow: () => clock.push('narrow'), widen: () => clock.push('widen') },
  })
  const said: string[] = []
  Object.assign(rt.diag, { engineDiagnostic: (name: string) => said.push(name) })
  Object.assign(rt.context, {
    arriving: () => arriving.now,
    ...(veil !== undefined && { loadingVeil: veil }),
  })
  return { rt, arriving, clock, said }
}

test('veiled by default, the images are withheld while the view ahead loads, the loop given the whole frame', () => {
  const { rt, arriving, clock, said } = loadingRt()
  followFirstImage(rt)
  assert.deepEqual(
    [rt.run.imageWithheld, rt.run.initialLoad, clock, said],
    [true, true, ['widen'], []],
  )
  arriving.now = false
  followFirstImage(rt)
  assert.deepEqual(
    [rt.run.imageWithheld, rt.run.initialLoad, said],
    [false, false, ['first-image']],
  )
  Object.assign(rt.run, { streamingBlocks: true })
  followFirstImage(rt)
  assert.equal(rt.run.imageWithheld, true, 'withheld while slow streaming blocks')
})

test('unveiled, every image is shown as it is drawn while the view loads, and after it', () => {
  const { rt, arriving, clock, said } = loadingRt(false)
  followFirstImage(rt)
  assert.deepEqual(
    [rt.run.imageWithheld, rt.run.initialLoad, clock, said],
    [false, true, ['narrow'], []],
    'shown, the load under way',
  )
  arriving.now = false
  followFirstImage(rt)
  assert.deepEqual(
    [rt.run.imageWithheld, rt.run.initialLoad, said],
    [false, false, ['first-image']],
  )
  Object.assign(rt.run, { streamingBlocks: true })
  followFirstImage(rt)
  assert.equal(rt.run.imageWithheld, false, 'never withheld')
})
