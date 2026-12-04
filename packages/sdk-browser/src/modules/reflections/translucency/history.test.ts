// The traced translucency's history carried from one image to the next moves only once the image
// that wrote it is submitted (`commitOnSubmit`), counted in the images drawn (`run.images`): an
// image encoded then dropped — asked and not drawn — leaves the history the image before wrote, and
// its retry, the same image, reads it in the turn it was written in. The lit quad's session drawn,
// its traced translucency encoded over a scene trace standing in for the lighting's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession, turn } from '../../../frame/slots/passSlot.fixture.ts'
import { frontStamp } from '../../../lighting/reflections/frontLayer.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'
import { encodeTracedTranslucency, tracedTranslucencyHistory } from './stage.ts'
import { GRANTS, sceneRays } from './stage.fixture.ts'

test("an image dropped leaves the traced translucency's history the image before wrote; its retry reads it", async (t) => {
  const context = { reflectionQuality: 'off', rayTracedTranslucency: 'on' }
  const session = litSession(context as never, undefined, GRANTS)
  t.after(() => session.close())
  await session.backend.prepare()
  await draw(session.backend, 2)
  const { rt } = session,
    device = rt.gpu.device!
  const kept = rt.surfaceAtlas
  /** The traced translucency encoded at image `image`, its frame the next one: whether it drew. */
  const encode = (image: number) => {
    rt.run.frame++
    rt.run.images = image
    rt.gpu.reflection!.front.drawn = frontStamp(rt.run.frame)
    Object.assign(rt, { surfaceAtlas: { lighting: { rays: sceneRays(rt.run.frame) } } })
    const encoder = device.createCommandEncoder()
    try {
      return { drew: encodeTracedTranslucency(rt, device, encoder), encoder }
    } finally {
      Object.assign(rt, { surfaceAtlas: kept })
    }
  }
  // Its kernels land: each encode dropped.
  for (let at = 0; at < 50; at++) {
    const { drew, encoder } = encode(9)
    dropSubmitted(encoder)
    if (drew) break
    await turn()
  }
  const first = encode(10)
  assert.equal(first.drew, true, 'traced')
  commitSubmitted(first.encoder)
  const held = tracedTranslucencyHistory(rt.gpu)
  assert.equal(held?.lastFrame, 10, 'image 10 submitted: its history kept')
  const dropped = encode(11)
  dropSubmitted(dropped.encoder)
  assert.deepEqual(tracedTranslucencyHistory(rt.gpu), held, 'image 11 dropped: nothing moved')
  const retry = encode(11)
  commitSubmitted(retry.encoder)
  assert.deepEqual(tracedTranslucencyHistory(rt.gpu), { turn: 1 - held!.turn, lastFrame: 11 })
})
