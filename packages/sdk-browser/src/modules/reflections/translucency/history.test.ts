// The traced translucency's history carried from one image to the next moves only once the image
// that wrote it is submitted (`commitOnSubmit`), counted in the images drawn (`run.images`): an
// image encoded then dropped — asked and not drawn — leaves the history the image before wrote, and
// its retry, the same image, reads it in the turn it was written in. The lit quad's session drawn,
// its traced translucency encoded over a scene trace standing in for the lighting's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession, turn } from '../../../frame/slots/passSlot.fixture.ts'
import { NO_SCENE_MASKS } from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { sceneMaskBindings } from '../../../lighting/rays/sceneTrace/sceneMaskWgsl.ts'
import { frontStamp } from '../../../lighting/reflections/frontLayer.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'
import { encodeTracedTranslucency, tracedTranslucencyHistory } from './stage.ts'

/** What the trace's layouts bind, on a device that grants the stage. */
const GRANTS = {
  maxStorageBuffersPerShaderStage: 10,
  maxSampledTexturesPerShaderStage: 48,
  maxStorageTexturesPerShaderStage: 8,
}

/** The scene trace of the image `frame` the lighting would make, standing in: its nodes, its
 *  any-hit test's reads and its hold of the graph masks, which hands the kernels of none. */
function sceneRays(frame: number) {
  const lanes = sceneMaskBindings(0).color.lanes.length
  return {
    frame,
    mirrorsAlone: false,
    views: { nodes: {}, frames: {}, worlds: {}, tree: {} },
    sceneTrace: {
      params: {},
      geometry: {},
      table: {},
      maskReads: {
        sampler: {},
        table: {},
        frame: {},
        color: { views: Array.from({ length: lanes }, () => ({})), pages: { buffer: {} } },
      },
      maskHold: {
        use: (_id: string, _key: string, make: (programs: typeof NO_SCENE_MASKS) => unknown) => ({
          kernel: make(NO_SCENE_MASKS),
        }),
      },
    },
  }
}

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
