// A session that wants the shadows after its first image — opened while their module was off, then
// started — asks the maps' programs off the frame (`askShadowPrograms`): each image meanwhile is the
// image of `shadowQuality: 0`, drawn at once, no frame held on them; once they land the shadows swap
// in, the view told once (`programLanded`), however many images asked while they compiled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, turn } from '../../frame/slots/passSlot.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { shadowsLanded, shadowsOn } from '../../lighting/shadows/vsm/frame/vsmGates.ts'
import { compilesHeld, shadowedWorld, type Session } from './shadowedWorld.fixture.ts'

/** Whether a light of `session` takes a shadow this image: a slice of the maps. */
const shadowed = ({ rt }: Session) => {
  const { store } = rt.lights
  for (let slot = 0; slot < store.count; slot++) if (store.sliceOf(slot) !== -1) return true
  return false
}

/** The causes `session`'s frame gate is told of its resources from now on. */
function heard({ rt }: Session) {
  const causes: number[] = []
  const { gate } = rt.run
  const told = gate.resourcesChanged.bind(gate)
  gate.resourcesChanged = (cause: number) => {
    causes.push(cause)
    told(cause)
  }
  return causes
}

test("started after the first image: drawn as off, never held, while the maps' programs compile; swapped in once, told once", async (t) => {
  const world = shadowedWorld(t)
  world.modules.page.set('shadows', false)
  const session = world.open()
  const { hold, land } = compilesHeld(session)
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  assert.equal(world.served.asked(), 0, 'no code fetched while the module is off')
  hold()
  world.modules.page.set('shadows', true)
  session.backend.render(cameraAt(0.1, 5))
  for (let waited = 0; waited < 2000 && !world.served.demand.arrived; waited++) await turn()
  assert.equal(world.served.demand.arrived, true, 'the code fetched once the module started')
  const causes = heard(session)
  for (let image = 0; image < 3; image++) {
    const drawn = session.drawnImages()
    session.backend.render(cameraAt(0.12 + image * 0.02, 5))
    await turn()
    assert.equal(session.drawnImages(), drawn + 1, 'drawn, never held on the programs')
    assert.equal(shadowsLanded(session.rt.lights), false, 'the programs compile')
    assert.equal(shadowsOn(session.rt), false)
    assert.equal(shadowed(session), false, 'the image of shadowQuality 0')
  }
  assert.equal(session.waitedFor().includes('shadows maps programs'), false, 'no frame waits')
  land()
  for (let waited = 0; waited < 200 && !shadowsLanded(session.rt.lights); waited++) await turn()
  assert.equal(shadowsLanded(session.rt.lights), true, 'landed')
  const told = causes.filter((cause) => cause === CAUSE.programLanded).length
  assert.equal(told, 1, 'told once, however many images asked')
  await draw(session.backend, 2)
  assert.equal(shadowed(session), true, 'the shadows swapped in')
})
