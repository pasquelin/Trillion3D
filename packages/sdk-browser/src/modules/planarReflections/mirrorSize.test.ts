// A mirror drawn at the size of the image it is laid on (#1565): its mirrored view is drawn before the main image
// takes its size for the image (`drawFrameAt`), so it reads the size that image will take (`aheadImageSize`). After
// the render scale changes, every image's mirror is drawn at its own image's size, the image the size moves at
// included — before, at the size of the image before. Mutants, each red: the mirror reading the main image's size as
// it stands (`targetSize`); the size ahead read from the targets in place alone, those granted aside, which the
// image's entry swaps in, left out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, servedFamily, servedRun } from '../../frame/slots/passSlot.fixture.ts'
import { preparedOnArrival } from '../../frame/slots/slotArrival.fixture.ts'
import { setMainRenderScale } from '../../frame/backend/state/renderScale.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { HZ120, HZ60 } from '../../frame/scale/scaleFit.fixture.ts'
import { planarSide } from './mirror.ts'
import { planarSession } from './planarSession.fixture.ts'
import { loadPlanarReflectionsCode } from './kit.fixture.ts'

type PlanarSession = ReturnType<typeof planarSession>

/** `body` run over the floor mirror's session, its family served and prepared, given its runtime
 *  and `sizes`: the mirror's size as it stands and the one its image's size asks. */
async function mirrorRun(
  body: (
    session: PlanarSession,
    rt: PlanarSession['rt'],
    sizes: () => { mirror: number[]; image: number[] },
  ) => Promise<void>,
) {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession()
  await servedRun(served, session, async () => {
    await preparedOnArrival(session, served, 'planarReflections code')
    const { rt } = session
    const percentage = rt.context.scenePlanarReflection!.values[0]!.screenPercentage
    const sizes = () => {
      const view = rt.views.persistent.find(({ role }) => role === VIEW_ROLE.planarReflection)
      return {
        mirror: [...view!.viewport],
        image: [...rt.gpu.targetSize].map((side) => planarSide(side, percentage)),
      }
    }
    await body(session, rt, sizes)
  })
}

test('after the render scale changes, each image’s mirror is drawn at that image’s size, from the first', async () => {
  // The mirror's size and the one its image's size asks, read after an image.
  await mirrorRun(async (session, rt, read) => {
    setMainRenderScale(rt, 1)
    await draw(session.backend, 3)
    const whole = read()
    assert.deepEqual(whole.mirror, whole.image, 'held at one scale, the image’s size')
    setMainRenderScale(rt, 0.5)
    const after = []
    for (let image = 0; image < 4; image++) {
      await draw(session.backend, 1)
      after.push(read())
    }
    assert.notDeepEqual(after.at(-1)!.image, whole.image, 'the scale moves the image’s size')
    after.forEach(({ mirror, image }, k) =>
      assert.deepEqual(mirror, image, `image ${k} after the change: the mirror at its size`),
    )
  })
})

// The automatic scale: its controller lowers the scale it wants at the tick that counts the main image
// (`countMainImage`), which the frame does before any view drawn ahead of the main one — the mirror's included —, once:
// the mirror is drawn at the size the controller just chose, and the controller ticks, and the image is counted, once
// an image. Mutants, each red: the main image counted at its entry alone (the mirror at the scale the controller wanted
// before its tick); counted again at its entry after the frame counted it ahead (two ticks and two counts an image).
test('under the automatic scale, each image’s mirror is drawn at the size its controller chose for it, the image counted once', async () => {
  await mirrorRun(async (session, rt, sizes) => {
    setMainRenderScale(rt, { min: 0.25, max: 1 })
    const { scale } = rt.views.main,
      { tick, drew } = scale
    // Its ticks counted, each on a display of 120 Hz with a GPU timer (`lowered`, `scaleFit.fixture.ts`): the frames
    // of a test follow no display.
    let ticks = 0,
      clock = 0,
      step = HZ120
    scale.tick = (_now, _timed, withheld) => (
      ticks++,
      tick.call(scale, (clock += step), true, withheld)
    )
    // The main images entered: the gate's entry of an image of the main view, not captured.
    const { gate } = rt.run,
      enter = gate.enterFrame
    let entered = 0
    gate.enterFrame = (...args) => {
      if (rt.views.active === rt.views.main && !rt.capture.capturing) entered++
      return enter.apply(gate, args)
    }
    // Each main image drawn: its size just set in the targets (`drawFrameAt`, which tells the controller), the mirror
    // drawn before it for it, and the images and ticks counted so far.
    const drawn: {
      mirror: number[]
      image: number[]
      counted: number
      ticked: number
      entered: number
    }[] = []
    scale.drew = (...args) => {
      drawn.push({
        ...sizes(),
        counted: rt.views.mainImages,
        ticked: ticks,
        entered,
      })
      return drew.apply(scale, args)
    }
    // Each image told to the controller as 20 ms of GPU, past the display's budget (`lowered`), till it lowers the
    // scale; then the display's refresh moves to 60 Hz, which a tick reads: the history forgotten, the scale goes
    // back up at that tick (`tickScale`), the move the frame's views drawn ahead of the main one must see.
    for (let image = 0; image < 120 && scale.wanted() === 1; image++) {
      await draw(session.backend, 1)
      if (scale.measuring) scale.hold()
      else scale.observe(20, scale.wanted())
    }
    const lowered = scale.wanted()
    step = HZ60
    for (let image = 0; image < 60; image++) await draw(session.backend, 1)
    assert.ok(
      lowered < 1 && scale.wanted() > lowered,
      `lowered to ${lowered}, then back to ${scale.wanted()}`,
    )
    drawn.forEach(({ mirror, image }, k) =>
      assert.deepEqual(mirror, image, `main image ${k}: the mirror at its size`),
    )
    // One tick and one count an image entered: between two images drawn, as many of each as entered.
    for (let k = 1; k < drawn.length; k++) {
      const [now, before] = [drawn[k]!, drawn[k - 1]!],
        images = now.entered - before.entered
      assert.deepEqual(
        [now.counted - before.counted, now.ticked - before.ticked],
        [images, images],
        `main image ${k}: counted and ticked once an image`,
      )
    }
  })
})
