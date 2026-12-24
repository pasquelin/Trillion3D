// The session's first image waits for the content the world still has on its way to it (`viewLoading`, `EngineContext.arriving`):
// a terrain made while the session opened joined it after its opening, outside the image until the classes of its material's
// program compiled (`classGate.ts`), and the first images showed the sky's ground where it stands — a grey ground shining like a
// mirror under the meadow's blades for 4 to 15 s, then the soil's photographs (#1682).
// Mutant: `|| rt.context.arriving?.() === true` dropped from `viewLoading`, red: the first image released with the terrain on its way.
import test from 'node:test'
import assert from 'node:assert/strict'
import { followFirstImage } from './firstImage.ts'
import { settledRt } from './hold.fixture.ts'
import { unsettledMask } from './unsettled.ts'
import { track } from '../../lighting/deferred/compileLedger.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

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

// A cut whose list of visible clusters is too short draws what fits: a bed of pebbles had holes, or was missing, in the first
// images shown (#1745). The roots a join brought are in no readback yet, then the readback asks a longer list, made beside.
// Mutants: `selection.unread` dropped from `viewLoading`, `selection.short` dropped from the mask of the run; each red.
test('the first image waits for the first readback of the roots that joined, then for the list their cut asked', () => {
  const { rt } = loadingRt()
  const cut = { unread: true, short: false }
  Object.assign(rt.run, { gpuSelection: cut })
  const withheld = () => (followFirstImage(rt), rt.run.imageWithheld)
  assert.equal(withheld(), true, 'no readback counted the roots that joined')
  Object.assign(cut, { unread: false, short: true })
  assert.equal(withheld(), true, 'the list is made longer beside the one in place')
  assert.ok(unsettledMask(rt), 'a still view draws on until the longer list is in place')
  cut.short = false
  assert.equal(withheld(), false)
  cut.unread = true
  assert.equal(withheld(), false, 'shown on: a join after the first image withholds none')
})

test('the first image waits for the programs its frames are held on', async () => {
  const { rt } = loadingRt()
  const { promise, resolve } = createDeferred<void>()
  const device = {} as GPUDevice
  Object.assign(rt.gpu, { device })
  track(device, promise, true, 'a program')
  followFirstImage(rt)
  assert.equal(rt.run.initialLoad, true, 'no image is drawn yet: none was shown')
  resolve()
  await promise
  await turns(1)
  followFirstImage(rt)
  assert.equal(rt.run.initialLoad, false)
})
