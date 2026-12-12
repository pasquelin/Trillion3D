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
import { planarSide } from './mirror.ts'
import { planarSession } from './planarSession.fixture.ts'
import { loadPlanarReflectionsCode } from './kit.fixture.ts'

test('after the render scale changes, each image’s mirror is drawn at that image’s size, from the first', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession()
  await servedRun(served, session, async () => {
    await preparedOnArrival(session, served, 'planarReflections code')
    const { rt } = session
    const percentage = rt.context.scenePlanarReflection!.values[0]!.screenPercentage
    // The mirror's size and the one its image's size asks, after an image.
    const read = () => {
      const view = rt.views.persistent.find(({ role }) => role === VIEW_ROLE.planarReflection)
      return {
        mirror: [...view!.viewport],
        image: [...rt.gpu.targetSize].map((side) => planarSide(side, percentage)),
      }
    }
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
