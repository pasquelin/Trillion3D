// A sky turned on after the first image while the view shows no lit scene: the clouds it cannot
// draw hold the landing back no more, so the sky lands with every part the view can show.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw } from '../../frame/slots/passSlot.fixture.ts'
import { skyShown } from './shown.ts'
import { programsHeld, skySession, start, untilShown } from './session/kit.fixture.ts'

test('a view of no lit scene lands the sky without waiting for the clouds it cannot draw', async () => {
  const { served, gate, session } = skySession()
  // The clouds' programs held for the whole test: a landing that waited for them never comes.
  const { hold, land } = programsHeld(session, /cloud view/)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    session.rt.lights.store.setView('unlit')
    hold()
    start(session, gate, { skyLight: false, clouds: true })
    await untilShown(session)
    assert.equal(skyShown(session.rt), true, 'landed without the clouds')
  } finally {
    land()
    await session.close()
    served.restore()
  }
})
