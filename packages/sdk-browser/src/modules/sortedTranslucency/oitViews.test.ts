// The sorted translucency's buffers are each view's own: the runtime's GPU group is one object whose members are traded with the view
// drawn (`useWebgpuView`), the view's key among them (`viewKey`), so two views of two sizes drawn in turn each keep their buffers, their
// grant and their demand, both sort and both rest, and the release of one view's targets gives back its own alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { disposeOit, oitBuffersOf } from './oitResources.ts'
import { PIXELS, SAMPLES, session, settle } from './oitResources.fixture.ts'

test('two views of two sizes drawn in turn keep each its own sorted buffers: both sort, both rest, and the release of one gives back its own alone', async () => {
  const s = session(Infinity)
  // The runtime's one GPU group, and each view's key, which comes into it with the view drawn.
  const gpu: { viewKey?: object } = {}
  const main = {},
    side = {}
  const image = async (key: object, pixels: number) => {
    gpu.viewKey = key
    const encoder = s.encode()
    const buffers = oitBuffersOf(s.gpu.device, gpu, encoder, pixels, SAMPLES, s.host)
    await settle()
    dropSubmitted(encoder)
    return buffers
  }
  try {
    let mainBuffers, sideBuffers
    for (let frame = 0; frame < 3; frame++) {
      mainBuffers = await image(main, PIXELS)
      sideBuffers = await image(side, PIXELS / 4)
    }
    assert.ok(mainBuffers && sideBuffers, 'each view sorts, at its own size')
    assert.deepEqual([mainBuffers.pixels, sideBuffers.pixels], [PIXELS, PIXELS / 4])
    const told = s.causes.length
    for (let frame = 0; frame < 3; frame++) {
      assert.equal(await image(main, PIXELS), mainBuffers, 'the main view keeps its buffers')
      assert.equal(await image(side, PIXELS / 4), sideBuffers, 'the side view keeps its own')
    }
    assert.equal(s.causes.length, told, 'both rest: no grant lands, nothing draws them again')
    gpu.viewKey = side
    disposeOit(s.gpu.device, gpu)
    assert.equal(await image(side, PIXELS / 4), undefined, 'the side view’s released: asked anew')
    assert.equal(await image(main, PIXELS), mainBuffers, 'the main view’s kept')
  } finally {
    for (const key of [main, side]) disposeOit(s.gpu.device, { viewKey: key })
    s.finish()
  }
})
