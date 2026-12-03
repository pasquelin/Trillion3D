// What the displacement's code gives back (`release.ts`, the pass slots' `release`): the module's
// stop, reached outside any frame (`Engine.releasePassSlot`), gives back the instance the session's
// rasters hold, retired with the image that may still name it, and the shadow maps' chain lets go of
// it; it answers whether it held any, and the next image that tessellates makes it again. The
// session's close gives it back with its rasters.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { passSlotEngine } from '../../frame/slots/run.ts'
import { destroyAllRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { displacedSession } from './displacedSession.fixture.ts'
import { loadDisplacementCode } from './kit.fixture.ts'

test("the displacement's stop gives back the raster's instance, retired with the image that may name it, and the next image makes it again", async () => {
  const served = servedFamily('displacement', loadDisplacementCode)
  served.open()
  const { session, held, live } = displacedSession(true)
  try {
    await session.backend.prepare()
    await draw(session.backend, 1)
    assert.ok(held() && live() > 0, 'the instance made by the code')
    const { rt } = session
    const device = rt.gpu.device!
    // An image held open for its slot, which may still name the instance's buffers.
    openEncoder(device, () => device.createCommandEncoder())
    const engine = passSlotEngine(rt)
    assert.equal(engine.releasePassSlot('displacement'), true, 'it held one')
    assert.equal(held(), undefined, 'the raster holds none')
    assert.ok(live() > 0, 'none destroyed while an image may name them')
    destroyAllRetired(device)
    assert.equal(live(), 0, 'all destroyed once none may')
    assert.equal(engine.releasePassSlot('displacement'), false, 'nothing left to give back')
    await draw(session.backend, 1)
    assert.ok(held(), 'made again by the next image')
  } finally {
    session.close()
    served.restore()
  }
})

test("a session's close gives back the tessellation its rasters hold", async () => {
  const served = servedFamily('displacement', loadDisplacementCode)
  served.open()
  const { session, held, live } = displacedSession(true)
  try {
    await session.backend.prepare()
    await draw(session.backend, 1)
    assert.ok(held())
    await session.backend.dispose()
    destroyAllRetired(session.gpu.device)
    assert.equal(live(), 0, "the tessellation's buffers destroyed")
  } finally {
    session.close()
    served.restore()
  }
})

test('a session with no device holds nothing of it to give back', async () => {
  const { passSlot } = await loadDisplacementCode()
  const rt = { gpu: {}, vis: {}, views: { active: {}, main: {}, persistent: [] } }
  assert.equal(passSlot.release!(rt as unknown as WebgpuPagesRuntime), false)
})
