// A view at rest when the subsurface module is switched back on draws the scattering again without
// the camera moving: the module's gate is no revision the frame's hold reads, so its start marks the
// session's views to be drawn again once (`Engine.passSlotStarted`, which a world's slot life calls,
// `slotTurned`); its stop, giving back what the code held, marks them too (`releasePassSlot`), so the
// still view is drawn without it. Over the lit quad wearing a thin sheet that transmits.
import test from 'node:test'
import assert from 'node:assert/strict'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { createSubsurfaceGate } from './world/engine.ts'
import {
  drawStill,
  heldStill,
  scatteredUntilDrawn,
  scatterings,
  sheetSession,
} from './subsurfaceSession.fixture.ts'
import { loadSubsurfaceCode } from './kit.fixture.ts'

test('a view at rest draws the scattering again once its module starts, and draws on without it once it stops', async () => {
  const served = servedFamily('subsurface', loadSubsurfaceCode)
  served.open()
  const gate = createSubsurfaceGate()
  const session = sheetSession(gate)
  try {
    await session.backend.prepare()
    assert.ok(await scatteredUntilDrawn(session), 'scattered')
    assert.ok(await heldStill(session), 'the view at rest is held')
    gate.drawn = false
    assert.equal(session.backend.releasePassSlot('subsurface'), true, 'what it held given back')
    const drawn = session.drawnImages()
    const scattered = scatterings(session)
    await drawStill(session)
    assert.ok(session.drawnImages() > drawn, 'the still view drawn again, without it')
    assert.equal(scatterings(session), scattered)
    assert.ok(await heldStill(session), 'at rest again')
    gate.drawn = true
    await drawStill(session)
    assert.equal(scatterings(session), scattered, 'the word alone moves nothing the hold reads')
    session.backend.passSlotStarted()
    // Its programs, let go by the stop, are made again: still images until they landed.
    for (let image = 0; image < 50 && scatterings(session) === scattered; image++) {
      await drawStill(session)
      await new Promise((land) => setTimeout(land, 1))
    }
    assert.ok(scatterings(session) > scattered, 'the start draws the still view with it again')
  } finally {
    session.close()
    served.restore()
  }
})
