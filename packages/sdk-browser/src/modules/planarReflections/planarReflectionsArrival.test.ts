// The planar reflections' code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its
// family served by the test behind a gate: a session whose scene holds a planar reflection ends its
// preparation once the code arrived, its mirrored view drawn from its first images once its raster cut at
// its plane landed, nothing drawn before; a scene that
// comes to hold one later draws on without the code, no frame held, no mirrored view made, and a
// page's read waits for the code; a scene with none never loads it; the code's release gives back
// every mirrored view and what it holds, and the session's close does too. What waits is read on
// the compile ledger of the session's own handle of the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  draw,
  drawnNeverLoading,
  servedFamily,
  servedRun,
} from '../../frame/slots/passSlot.fixture.ts'
import { preparedOnArrival, wantedLater } from '../../frame/slots/slotArrival.fixture.ts'
import { FLOOR_MIRROR, planarSession } from './planarSession.fixture.ts'
import { loadPlanarReflectionsCode } from './kit.fixture.ts'
import { clippingOf } from '../../gpu/core/clipDistances.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'planarReflections code'

test('a session whose scene holds a planar reflection ends its preparation once the code arrived, and draws its mirror', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession()
  await servedRun(served, session, async () => {
    await preparedOnArrival(session, served, CODE)
    await draw(session.backend, 3)
    assert.equal(session.views(), 1, 'its mirrored view held')
    assert.ok(session.alive() > 0, 'its image and blocks held')
    assert.ok(session.prefiltered() > 0, 'its image prefiltered')
  })
})

// Nothing rather than wrong (#1565): a mirror's view draws with the raster cut at its plane made apart for it, which it
// asks and which lands behind the images. While it has not landed, the mirror draws and lays nothing — before, it drew
// with the session's raster, uncut, the part of an object under the plane reflected —; once it landed, it draws.
test('a mirror draws and lays nothing while its raster cut at its plane has not landed, then draws with it', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession()
  await servedRun(served, session, async () => {
    await preparedOnArrival(session, served, CODE)
    const { rt } = session
    // A cut set asked over the outputs in place that does not land.
    rt.vis.clipped = { clipping: clippingOf(rt.gpu.device!), rasters: rt.vis.rasters }
    await draw(session.backend, 6)
    assert.equal(session.prefiltered(), 0, 'no mirror drawn while it has not landed')
    assert.equal(session.passes('planar reflection composite'), 0, 'none laid')
    // Let go: asked again, it lands, and the mirror is drawn with it.
    rt.vis.clipped = undefined
    await draw(session.backend, 6)
    // Read again: the frames set it.
    const landed = (vis: { clipped?: { made?: unknown } }) => vis.clipped?.made
    assert.ok(landed(rt.vis), 'landed')
    assert.ok(session.prefiltered() > 0, 'drawn once it landed')
    // Drawn from the image's own mirrored camera (`drawnFor`): laid.
    assert.ok(session.passes('planar reflection composite') > 0, 'laid once drawn')
  })
})

// The raster cut at a mirror's plane is the mirrors' alone: the last one gone, it goes, and no change of the graph makes
// it again. Before, it was held for good and made again at each change of the graph, no mirror in the scene.
test('the last mirror gone, its raster cut at the plane is let go', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession()
  await servedRun(served, session, async () => {
    await preparedOnArrival(session, served, CODE)
    await draw(session.backend, 6)
    const { rt } = session
    assert.ok(rt.vis.clipped?.made, 'held while the mirror draws')
    session.store.remove(FLOOR_MIRROR.id)
    await draw(session.backend, 2)
    assert.equal(rt.vis.clipped, undefined, 'let go with the last mirror')
  })
})

test('a scene that comes to hold a planar reflection draws on without the code, and a read waits for it', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession(false)
  await servedRun(served, session, async () => {
    await wantedLater(
      session,
      served,
      CODE,
      () => session.store.add(FLOOR_MIRROR),
      () => assert.equal(session.views(), 0, 'no mirrored view while its code is on its way'),
    )
    await draw(session.backend, 2)
    assert.equal(session.views(), 1, 'its mirrored view made once its code arrived')
  })
})

test('a scene with no planar reflection runs its frames and never loads their code', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession(false)
  await drawnNeverLoading(served, session, () =>
    assert.deepEqual([session.views(), session.alive(), session.prefiltered()], [0, 0, 0]),
  )
})

test("the code's release gives back every mirrored view and all it holds; the close too", async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  served.open()
  const session = planarSession()
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(session.views(), 1, 'its mirrored view held')
    assert.equal(session.backend.releasePassSlot('planarReflections'), true, 'it held some')
    assert.equal(session.views(), 0, 'the mirrored view left at once')
    await session.givenBack()
    assert.equal(session.alive(), 0, 'all it held destroyed')
    assert.equal(session.backend.releasePassSlot('planarReflections'), false, 'nothing left')
    await draw(session.backend, 2)
    assert.equal(session.views(), 1, 'the next image makes it again')
  })
  assert.equal(session.alive(), 0, 'the close gives back what they held')
})
