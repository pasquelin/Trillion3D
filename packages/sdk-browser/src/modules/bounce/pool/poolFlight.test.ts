// A STILL VIEW BESIDE ONE THAT FLIES (`poolWaits.ts`, #1773): it takes what the world changed and holds while the flight goes on, then takes
// the light of the cells its own images opened once the flight is over, or once the view that flew is drawn no more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OLD, walkedPool, type WalkClock, type WalkView } from './poolWalk.fixture.ts'

const viewAt = (x: number, heading: number): WalkView => ({
  ...{ key: {}, x, heading, images: 0, moved: 0 },
})

/** A pool two views read, `flown` and `still`, at `budget` probes an image, its statistics read `late` images after. */
async function twoViews(budget: number, late: number) {
  const clock: WalkClock = { now: 1, world: 0 }
  const walked = await walkedPool(clock, 64)
  const { pool, image, mappings } = walked
  const flown = viewAt(0, 0),
    still = viewAt(0, 3)
  const draw = (view: WalkView, moved: boolean) => {
    pool.viewDrawn(view.key, moved, false)
    view.images++
    image(view, 'drawn', budget)
  }
  let first = true
  /** An image of the loop: the view that flies at its place `k` where one is given, then the still view unless it holds. Whether it was
   *  drawn. */
  const loop = async (k?: number) => {
    if (k !== undefined) {
      Object.assign(flown, { x: k % 4, moved: ++clock.now })
      draw(flown, true)
    }
    const drawn = first || pool.workingFor(still.key)
    if (drawn) draw(still, first)
    first = false
    await mappings.land(late)
    return drawn
  }
  return { ...walked, clock, flown, still, loop }
}

// Mutant: the cells a still view's jitter opens again and again beside a flight waited for one by one, red: it never holds.
test('beside a camera in flight, a still view takes the lights that changed and holds while the flight goes on', async () => {
  for (const budget of [1, 4, 24])
    for (const late of [1, 3]) {
      const { pool, flaw, changed, clock, still, loop } = await twoViews(budget, late)
      let last = 0
      for (let k = 0; k < 160; k++) {
        if (k === 10) {
          clock.world = ++clock.now
          changed()
          pool.restart()
        }
        if (await loop(k)) last = k
        else assert.ok(!flaw(still)?.startsWith(OLD), `it holds at ${k}: ${flaw(still)}`)
      }
      assert.ok(last >= 10, 'the lights that changed wake it')
      assert.ok(last < 80, `budget ${budget}, ${late} late: still drawn at ${last}`)
    }
})

// Mutant: a view that left kept in flight (`viewLeft` doing nothing), red at each budget: the cells the still view opened beside it keep the
// light filtered before their neighbours were traced.
test('a view that flew and is drawn no more leaves no old light in the still view beside it', async () => {
  let old = 0
  for (const budget of [1, 2, 4, 8, 24])
    for (const late of [1, 3])
      for (const images of [6, 30]) {
        const { pool, flaw, flown, still, loop } = await twoViews(budget, late)
        for (let k = 0; k < images; k++) await loop(k)
        for (let k = 0; k < 3; k++) await loop()
        if (!pool.workingFor(still.key) && flaw(still)) old++
        pool.viewLeft(flown.key)
        for (let k = 0; k < 200; k++) await loop()
        const said = `budget ${budget}, ${late} late, ${images} images flown`
        assert.equal(pool.workingFor(still.key), false, said)
        assert.equal(flaw(still), undefined, said)
        assert.equal(pool.working, false, said)
      }
  assert.ok(old > 0, 'a flight held some still view on it')
})
