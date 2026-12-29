// The session's first image waits for the content the world still has on its way to it (`viewLoading`, `EngineContext.arriving`):
// a terrain made while the session opened joined it after its opening, outside the image until the classes of its material's
// program compiled (`classGate.ts`), and the first images showed the sky's ground where it stands — a grey ground shining like a
// mirror under the meadow's blades for 4 to 15 s, then the soil's photographs (#1682).
// Mutant: `|| rt.context.arriving?.() === true` dropped from `viewLoading`, red: the first image released with the terrain on its way.
import test from 'node:test'
import assert from 'node:assert/strict'
import { followFirstImage } from './firstImage.ts'
import { shownRootWaits } from '../../placement/growth/growthOf.ts'
import { settledRt } from './hold.fixture.ts'
import { createPlacementRows, writePlacementRow } from '../../placement/rows/rows.ts'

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

// Everything joined, but the cut over its roots took seconds: the first image of a dense world was
// its sky and two trees, whole two seconds later (#1606).
// Mutant, red: `shownRootWaits` dropped from `viewLoading`; `rowParked` dropped from it.
test('the first image waits for the cut that takes what joined, unless refused or hidden', () => {
  const waits = (state: { asked?: boolean; making?: Promise<void> }, shown: boolean) => {
    const { rt } = loadingRt(() => false)
    const rows = createPlacementRows(1)
    writePlacementRow(rows, 0, null, shown, 1)
    const roots = [{ placement: { rows, index: 0 } }]
    Object.assign(rt, { growth: { roots, copies: [], appended: 0, asked: false, ...state } })
    followFirstImage(rt)
    return rt.run.imageWithheld
  }
  assert.equal(waits({ making: Promise.resolve() }, true), true, 'its cut being made')
  assert.equal(waits({ asked: true }, true), true, 'its cut asked')
  assert.equal(waits({ making: Promise.resolve() }, false), false, 'hidden: its stand-in draws')
  assert.equal(waits({}, true), false, 'refused: it would wait for good')
})

// Mutant, red: the box of a waiting root not asked of the view.
test('what waits for its cut out of the view holds no first image', () => {
  const rows = createPlacementRows(1)
  writePlacementRow(rows, 0, null, true, 1)
  const elements = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 30, 0, 0, 1])
  const roots = [
    { placement: { rows, index: 0 }, localBox: [-1, -1, -1, 1, 1, 1], world: { elements } },
  ]
  const growth = { roots, copies: [], appended: 0, asked: true } as never
  const seen = (from: number) => shownRootWaits(growth, (box) => box[0] >= from)
  assert.equal(seen(29), true, 'where its placement stands')
  assert.equal(seen(30), false, 'none of it past there')
})
