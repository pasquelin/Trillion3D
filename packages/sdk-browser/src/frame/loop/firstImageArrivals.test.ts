// The session's first image waits for the content the world still has on its way to it (`viewLoading`, `EngineContext.arriving`):
// a terrain made while the session opened joined it after its opening, outside the image until the classes of its material's
// program compiled (`classGate.ts`), and the first images showed the sky's ground where it stands — a grey ground shining like a
// mirror under the meadow's blades for 4 to 15 s, then the soil's photographs (#1682).
// Mutant: `|| rt.context.arriving?.() === true` dropped from `viewLoading`, red: the first image released with the terrain on its way.
import test from 'node:test'
import assert from 'node:assert/strict'
import { followFirstImage } from './firstImage.ts'
import { settledRt } from './hold.fixture.ts'

/** A session whose view loaded but for the world's content, its first image withheld; the diagnostics it says. */
function loadingRt(arriving?: () => boolean) {
  const rt = settledRt()
  Object.assign(rt.run, { initialLoad: true, imageWithheld: true, streamingBlocks: false })
  Object.assign(rt, { clock: { narrow: () => {}, widen: () => {} } })
  Object.assign(rt.context, { arriving })
  const said: string[] = []
  Object.assign(rt.diag, { engineDiagnostic: (name: string) => said.push(name) })
  return { rt, said }
}

test('the first image waits while the world has content on its way to the session, and is shown once it joined', () => {
  let arriving = true
  const { rt, said } = loadingRt(() => arriving)
  followFirstImage(rt)
  followFirstImage(rt)
  assert.deepEqual(
    [rt.run.initialLoad, rt.run.imageWithheld, said],
    [true, true, []],
    'withheld while it joins',
  )
  arriving = false
  followFirstImage(rt)
  assert.deepEqual(
    [rt.run.initialLoad, rt.run.imageWithheld, said],
    [false, false, ['first-image']],
  )
})

test('a session no world lends its arrivals to shows its first image once its view loaded', () => {
  const { rt, said } = loadingRt()
  followFirstImage(rt)
  assert.deepEqual(
    [rt.run.initialLoad, rt.run.imageWithheld, said],
    [false, false, ['first-image']],
  )
})

test('content on its way after the first image holds no image: the scene it joins is drawn meanwhile', () => {
  const { rt } = loadingRt(() => false)
  followFirstImage(rt)
  assert.equal(rt.run.imageWithheld, false)
  Object.assign(rt.context, { arriving: () => true })
  followFirstImage(rt)
  assert.equal(rt.run.imageWithheld, false, 'shown on: a join after it is drawn as it lands')
})
