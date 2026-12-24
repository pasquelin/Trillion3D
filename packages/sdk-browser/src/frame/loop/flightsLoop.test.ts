// The loop and a real pool of probes together (#1773): a view the page hides while others are held beside it leaves no old light in them,
// and the light converges. The planar reflections are asked before the main view, as the frame asks them (`../backend/pages.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame } from './hold.ts'
import { heldImage, quietRt } from './holdFrame.fixture.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import { walkedPool, type WalkView } from '../../modules/bounce/kit.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

/** The images the loop may ask before it rests. */
const RESTS_WITHIN = 200

/** A page: its main view, a mirror asked before it, a panel asked after it, and the pool that lights them. */
async function page(budget: number) {
  const { device } = fakeDevice()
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
    }
  }
  type Seen = ReturnType<typeof view>
  const main = view(0, rt.gpu),
    mirror = view(1, {}),
    panel = view(2, {})
  Object.assign(rt.views, { mainImages: 0, persistent: [mirror, panel] })
  Object.assign(rt.bounce, { wanted: true, probes: pool.pool })
  const draw = (it: Seen) => {
    pool.pool.viewDrawn(it.walk.key, it.due, it.due)
    it.due = it.redrawn = false
    it.walk.images++
    pool.image(it.walk, 'drawn', budget)
  }
  const ask = (it: Seen) => {
    if (!it.shown) return
    it.every = rt.views.mainImages - it.drawnBeside
    it.drawnBeside = rt.views.mainImages
    if (it.due || it.redrawn || pool.pool.workingFor(it.walk.key)) draw(it)
  }
  let established = false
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
    const held = !main.due && holdWebgpuFrame(rt, device)
    if (!held) draw(main)
    const rests = held && rt.run.frameHeld
    ask(panel)
    await pool.mappings.land(1)
    return rests && !panel.due
  }
  const rest = async () => {
    for (let k = 0; k < RESTS_WITHIN; k++) if (await image()) return
    assert.fail('the loop never rests')
  }
  /** `it` goes elsewhere: its next image is due. */
  const move = (it: Seen, heading: number) => {
    Object.assign(it.walk, { heading, x: (it.walk.x + 1) % 4 })
    pool.changed(it.walk)
    it.due = true
  }
  return { pool, main, mirror, panel, image, rest, move }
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
