// WHICH VIEWS A POOL KEEPS AWAKE (`poolWaits.ts`), by a random walk of a fixed seed: one to three views, still, moving, turning; the lights,
// the inputs and the whole cache changed; budgets short and long; images lost and undecided; statistics one to four images late; the cache
// frozen and back; a side pool some views alone want. Whatever came, once nothing changes any more:
// - every view holds;
// - none holds on light older than a change, at any image, whoever moves;
// - every probe a held view's last image read was traced after the last change it depends on, and filtered after the maps beside it were;
// - no still view was drawn for what another one did alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  OLD,
  walkedPool,
  type WalkClock,
  type WalkImage,
  type WalkView,
} from './poolWalk.fixture.ts'

/** A view of a walk: whether it wants the side pool, whether its next image is due of itself, and whether anything but another view's
 *  doing gave it a reason to be drawn since it last held. */
type Walker = WalkView & {
  side: boolean
  due: { moved: boolean; turned: boolean } | undefined
  reason: boolean
}

/** A generator of numbers in [0, 1) from `seed` (mulberry32). */
function randomOf(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

/** The images a pool at rest may take to settle a change. */
const SETTLED_WITHIN = 400

/** One walk: its views, its two pools, and what is wrong with it, said with its seed. */
async function walk(seed: number, runs: number) {
  const random = randomOf(seed)
  const pick = (n: number) => Math.floor(random() * n)
  const clock: WalkClock = { now: 1, world: 0 }
  const main = await walkedPool(clock, 64),
    side = await walkedPool(clock, 64)
  const pools = [main, side]
  const views: Walker[] = Array.from({ length: 1 + pick(3) }, (_, k) => ({
    ...{ key: {}, x: k, heading: pick(4), images: 0, moved: 0, side: pick(2) === 1, reason: true },
    due: { moved: true, turned: true },
  }))
  let frozen = false,
    budget = 4,
    late = 1,
    images = 0
  const wrong = (what: string) => assert.fail(`seed ${seed}, image ${images}: ${what}`)
  const wanted = (view: Walker) => (view.side ? pools : [main])
  // Every pool is asked, as the loop asks them (`unsettled.ts`): one the view does not want keeps it awake never.
  const holds = (view: Walker) => pools.every(({ pool }) => !pool.workingFor(view.key))
  const draw = (view: Walker, how: WalkImage) => {
    if (!view.reason) wrong(`view ${views.indexOf(view)} is drawn for what another one did alone`)
    images++
    view.images++
    for (const { pool } of pools)
      pool.viewDrawn(view.key, view.due?.moved ?? false, view.due?.turned ?? false)
    view.due = undefined
    for (const pool of wanted(view)) pool.image(view, how, budget)
  }
  /** An image of the loop: each view that is due or does not hold is drawn, then the statistics old enough land. */
  const step = async (how: () => WalkImage) => {
    let drawn = 0
    for (const view of views) {
      if (!view.due && holds(view)) continue
      draw(view, frozen ? 'frozen' : how())
      drawn++
    }
    for (const { mappings } of pools) await mappings.land(late)
    if (!frozen) for (const view of views) if (!view.due && holds(view)) check(view, OLD)
    return drawn
  }
  const changeWorld = () => {
    clock.world = ++clock.now
    for (const pool of pools) pool.changed()
    for (const view of views) view.reason = true
    const kind = pick(5)
    for (const { pool } of pools) {
      if (kind < 2) pool.restart()
      else if (kind < 4) pool.inputsMoved()
      else pool.discard()
    }
  }
  const go = (view: Walker, moved: boolean) => {
    view.reason = true
    view.due = { moved: moved || !!view.due?.moved, turned: true }
    view.heading = pick(4)
    for (const pool of pools) pool.changed(view)
    if (!moved) return
    view.x = pick(4)
    view.moved = ++clock.now
  }
  /** `view` holds: nothing its last images read is wrong, of the flaws that begin with `kind`. */
  const check = (view: Walker, kind = '') => {
    for (const pool of wanted(view)) {
      const flaw = pool.flaw(view)
      if (flaw?.startsWith(kind))
        wrong(`view ${views.indexOf(view)} holds in pool ${pools.indexOf(pool)}, ${flaw}`)
    }
  }
  /** A setting of `view` changed: its next image is due. */
  const redraw = (view: Walker) => {
    view.reason = true
    view.due ??= { moved: false, turned: false }
  }
  const settle = async () => {
    for (let quiet = 0, steps = 0; quiet < 6; steps++) {
      if (steps > SETTLED_WITHIN) wrong(`a view never holds (budget ${budget}, ${late} late)`)
      const drawn = await step(() => 'drawn')
      quiet = drawn || pools.some(({ mappings }) => mappings.waiting()) ? 0 : quiet + 1
    }
    if (frozen) return
    for (const view of views) {
      check(view)
      view.reason = false
    }
  }
  for (let run = 0; run < runs; run++) {
    budget = [1, 2, 6, 24][pick(4)]
    late = 1 + pick(4)
    const flying = pick(3) === 0 ? views[pick(views.length)] : undefined
    const trouble = pick(3) === 0
    for (let k = 4 + pick(20); k > 0; k--) {
      if (flying) go(flying, pick(4) !== 0)
      else if (pick(6) === 0) go(views[pick(views.length)], pick(2) === 0)
      if (pick(12) === 0) changeWorld()
      if (pick(40) === 0) {
        frozen = !frozen
        for (const view of views) redraw(view)
      }
      if (pick(20) === 0) {
        const view = views[pick(views.length)]
        view.side = !view.side
        redraw(view)
      }
      await step(() => {
        const how = trouble ? pick(6) : 6
        // An image lost is drawn again, for itself.
        return how === 0 ? 'lost' : how === 1 ? 'undecided' : 'drawn'
      })
    }
    await settle()
    if (!frozen) continue
    frozen = false
    for (const view of views) redraw(view)
    await settle()
  }
  return images
}

// Mutants, each red: a world change settled at its first round; the cells an image gives not waited for; a pool asked of views that do
// not want it; a frozen cache's restart kept waiting; a dropped image's view left as drawn.
test('whatever the views and the world did, each view holds on its own light and wakes for no other', async () => {
  const from = Number(process.env.POOL_WALK_SEED ?? 1),
    walks = Number(process.env.POOL_WALKS ?? 40)
  let images = 0
  for (let seed = from; seed < from + walks; seed++) images += await walk(seed, 6)
  assert.ok(images > 2000, `some thousand images: ${images}`)
})

// Mutant: the cells a still view's jitter opens again and again beside a flight waited for one by one, red: it never holds.
test('beside a camera in flight, a still view takes the lights that changed and holds while the flight goes on', async () => {
  for (const budget of [1, 4, 24])
    for (const late of [1, 3]) {
      const clock: WalkClock = { now: 1, world: 0 }
      const { pool, image, flaw, changed, mappings } = await walkedPool(clock, 64)
      const viewAt = (x: number, heading: number) => ({ key: {}, x, heading, images: 0, moved: 0 })
      const flown = viewAt(0, 0),
        still = viewAt(0, 3)
      const draw = (view: WalkView, moved: boolean) => {
        pool.viewDrawn(view.key, moved, false)
        view.images++
        image(view, 'drawn', budget)
      }
      let last = 0
      for (let k = 0; k < 160; k++) {
        if (k === 10) {
          clock.world = ++clock.now
          changed()
          pool.restart()
        }
        Object.assign(flown, { x: k % 4, moved: ++clock.now })
        draw(flown, true)
        if (k === 0 || pool.workingFor(still.key)) {
          draw(still, k === 0)
          last = k
        } else assert.ok(!flaw(still)?.startsWith(OLD), `it holds at ${k}: ${flaw(still)}`)
        await mappings.land(late)
      }
      assert.ok(last >= 10, 'the lights that changed wake it')
      assert.ok(last < 80, `budget ${budget}, ${late} late: still drawn at ${last}`)
    }
})
