// The loop and a real pool of probes together (#1773): a view the page hides while others are held beside it leaves no old light in them,
// and the light converges. The planar reflections are asked before the main view, as the frame asks them (`../backend/pages.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame } from './hold.ts'
import { heldImage, quietRt } from './holdFrame.fixture.ts'
import { capSkips } from '../capRule.ts'
import { referenceCapture } from '../reference/referenceCapture.ts'
import { referenceOptions } from '../reference/referenceMode.ts'
import { DRAWN_BECAUSE } from '../../diagnostic/why/names.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import { walkedPool, type WalkView } from '../../modules/bounce/kit.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

/** The images the loop may ask before it rests. */
const RESTS_WITHIN = 200

/** A display and the most images a second a view beside the main one is drawn at (`maxFrameRate`). */
type Cadence = { refreshMs: number; rate: number }
const EVERY_IMAGE: Cadence = { refreshMs: 1000 / 60, rate: Infinity }

/** A page: its main view, a mirror asked before it, a panel asked after it, and the pool that lights them. */
async function page(budget: number, { refreshMs, rate } = EVERY_IMAGE) {
  const { device, submits } = fakeDevice()
  const rt = heldImage(quietRt(), device)
  const pool = await walkedPool({ now: 1, world: 0 }, 64)
  const view = (x: number, gpu: object) => {
    const walk: WalkView = { key: viewKey(gpu), x, heading: 0, images: 0, moved: 0 }
    return {
      gpu,
      walk,
      every: 1,
      drawnBeside: 0,
      parked: false,
      shown: true,
      due: true,
      redrawn: false,
      drawnAt: -Infinity,
    }
  }
  type Seen = ReturnType<typeof view>
  const main = view(0, rt.gpu),
    mirror = view(1, {}),
    panel = view(2, {})
  // The world draws a view it capped again at its turn, till it is removed (`session/world/views.ts`).
  Object.assign(panel, { scheduled: rate !== Infinity })
  Object.assign(rt.views, { mainImages: 0, persistent: [mirror, panel] })
  Object.assign(rt.bounce, { wanted: true, probes: pool.pool })
  const draw = (it: Seen) => {
    pool.pool.viewDrawn(it.walk.key, it.due, it.due)
    it.due = it.redrawn = false
    it.walk.images++
    pool.image(it.walk, 'drawn', budget)
  }
  /** `it` asked by the page: whether it was drawn, an image after which the loop goes on. */
  const ask = (it: Seen) => {
    if (!it.shown) return false
    it.every = rt.views.mainImages - it.drawnBeside
    it.drawnBeside = rt.views.mainImages
    const draws = it.due || it.redrawn || pool.pool.workingFor(it.walk.key)
    if (draws) draw(it)
    return draws
  }
  // What the main view's own images ask of the device: the images it is held in, and the submits of those.
  const held = { images: 0, submits: 0 }
  let established = false,
    now = 0
  /** An image of the page: whether the loop rests after it. */
  const image = async () => {
    rt.views.mainImages++
    ask(mirror)
    if (main.due || pool.pool.workingFor(main.walk.key)) established = false
    else if (!established) {
      // The noise's canonical image, drawn before a view is held, traces no probe here.
      heldImage(rt, device)
      established = true
    }
    const from = submits.length
    const holds = !main.due && holdWebgpuFrame(rt, device)
    if (holds) {
      held.images++
      held.submits += submits.length - from
    } else draw(main)
    const rests = holds && rt.run.frameHeld && !rt.run.besideAwaited
    now += refreshMs
    let drawn = false
    if (!capSkips(rate, refreshMs, now - panel.drawnAt)) {
      drawn = ask(panel)
      panel.drawnAt = now
    }
    await pool.mappings.land(1)
    return rests && !panel.due && !drawn
  }
  const rest = async (within = RESTS_WITHIN) => {
    for (let k = 0; k < within; k++) if (await image()) return
    assert.fail('the loop never rests')
  }
  /** `it` goes elsewhere: its next image is due. */
  const move = (it: Seen, heading: number) => {
    Object.assign(it.walk, { heading, x: (it.walk.x + 1) % 4 })
    pool.changed(it.walk)
    it.due = true
  }
  /** The page stands at rest for `ms`: no image is asked. */
  const stand = (ms: number) => void (now += ms)
  return { rt, pool, held, main, mirror, panel, image, rest, move, stand }
}

// Mutants, each red: a view awaited for its flight alone, not its cells (the light never converges once it is hidden); the loop at rest while
// a view beside is awaited (the mirror, asked before the main view, keeps the light it was held on).
test('a panel hidden at any image of its flight leaves the light converged and no old light in the others', async () => {
  for (const budget of [1, 2, 4, 8, 24])
    for (const shown of [1, 2, 3, 4, 6, 9])
      for (const opens of [0, 1, 3]) {
        // Shown once, the mirror has no image to be drawn 1 or 3 before: one page plays both.
        if (shown === 1 && opens === 3) continue
        const { pool, main, mirror, panel, image, rest, move } = await page(budget)
        await rest()
        for (let k = 0; k < shown; k++) {
          if (k < 3) move(panel, k)
          // Another image of the mirror, which reads new cells while the panel flies: no move of its own.
          mirror.redrawn = shown - 1 - k === opens
          await image()
        }
        panel.shown = false
        await rest()
        const at = `budget ${budget}, hidden after ${shown} images, the mirror drawn ${opens} before`
        for (const it of [main, mirror]) assert.equal(pool.flaw(it.walk), undefined, at)
        assert.equal(pool.pool.working, false, `${at}: converged`)
        pool.pool.dispose()
      }
})

/** The images a view drawn every 120 needs, one probe traced at each: some fifteen of its own. */
const SLOW_RESTS_WITHIN = 4000

// Mutant: a scheduled view let go as any other, red: the loop rests between two of its images, on the light of the first.
for (const { name, ...cadence } of [
  { name: '1 of 120', rate: 1, refreshMs: 1000 / 120 },
  { name: '10 of 60', rate: 10, refreshMs: 1000 / 60 },
])
  test(`a panel capped at ${name} images a second, moved once, ends on its own light before the loop rests`, async () => {
    for (const budget of [1, 4, 24])
      for (const wakes of [true, false]) {
        const { pool, held, main, mirror, panel, image, rest, move, stand } = await page(
          budget,
          cadence,
        )
        await rest(SLOW_RESTS_WITHIN)
        // Woken from a rest, its image comes at once, whatever its rhythm; else at its turn, the loop kept drawing.
        if (wakes) stand(5000)
        else for (let k = 0; k < 250; k++) await image()
        const before = [main.walk.images, mirror.walk.images]
        move(panel, 1)
        await rest(SLOW_RESTS_WITHIN)
        const at = `budget ${budget}, ${wakes ? 'just woken' : 'at its rhythm'}`
        for (const it of [main, mirror, panel]) assert.equal(pool.flaw(it.walk), undefined, at)
        assert.equal(pool.pool.working, false, `${at}: converged`)
        // The loop has an image at each display tick, at rest or not (`../schedule/frameScheduler.ts`): those waited in cost no draw.
        assert.deepEqual([main.walk.images, mirror.walk.images], before, `${at}: the others hold`)
        assert.equal(held.submits, 0, `${at}: an image held asks nothing of the device`)
        assert.ok(panel.walk.images <= 20, `${at}: the panel alone is drawn, at its turns`)
        assert.ok(held.images >= panel.walk.images)
        pool.pool.dispose()
      }
  })

// Mutant: a forced image taken for the held one whatever is awaited beside, red: the samples begin on a light that still changes.
test('a reference capture asked while a panel flies draws its samples once the light is settled, whether the panel is drawn or not', async () => {
  for (const budget of [1, 4, 24])
    for (const shown of [true, false]) {
      const { rt, pool, main, panel, image, rest, move } = await page(budget)
      await rest()
      move(panel, 1)
      await image()
      panel.shown = shown
      // The capture forces the main view's draws (`../reference/referenceStand.ts`).
      rt.timing.forced.ask(1)
      const at = `budget ${budget}, the panel ${shown ? 'drawn' : 'hidden'}`
      let drawn: Promise<boolean> | undefined,
        sampling = false
      const { reference } = referenceOptions({ manifestUrl: 'm.json', reference: { factor: 1 } })
      await referenceCapture(reference!, {
        render: () => (drawn = image()),
        metrics: () => ({
          ...{ frameHeld: rt.run.frameHeld, besideAwaited: rt.run.besideAwaited },
          ...{ frameVerdict: 'drawn', renderWidth: 1, renderHeight: 1 },
          drawnBecause: DRAWN_BECAUSE[rt.run.imageAsked.because],
        }),
        read: async () => new Uint8Array(4),
        settle: async () => void (await drawn),
        stand: () => ({
          settleExposure() {},
          async beginSamples() {
            sampling = true
            assert.equal(pool.pool.working, false, `${at}: the light is settled`)
            // The image it holds on is drawn too: only a cell its own jitter opened there may lack the map beside it.
            assert.doesNotMatch(pool.flaw(main.walk) ?? '', /^old light/, at)
          },
          landed: async () => void (await drawn),
          ...{ sample() {}, sampleDrawn() {}, release() {} },
        }),
        now: () => 0,
      })()
      assert.ok(sampling, `${at}: held within the images a capture may take`)
      pool.pool.dispose()
    }
})
