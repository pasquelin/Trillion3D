// The decals are a module, on by default: a world that says nothing draws its decals as it always
// did, their code fetched by the first image of a session whose scene holds one, never by one that
// holds none. Off, every decal stays declared — the store as written — and none is laid nor adds its
// emission, no program is asked and nothing is fetched; the stop gives back all the session's
// decals hold, destroyed at once where no open image may name it; back on, they are drawn again at
// both their points. A turn of the word is told to the world (`turned`, which a world binds to its open
// session's release and image, `slotTurned`), and a session opened while the module is off is told
// so, as a stop is.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { DECALS_MODULE } from '../../../../sdk-core/src/modules/decals/descriptor.ts'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { draw } from '../../frame/slots/passSlot.fixture.ts'
import {
  emptyAsksNothing,
  moduleSession,
  stopGivesBack,
} from '../../frame/slots/slotModule.fixture.ts'
import { createDecalsGate } from './world/gate.ts'
import { DECALS_SLOT } from './engine.ts'
import { decalPasses, drawnUntil, withSign } from './decalSession.fixture.ts'
import { loadDecalCode } from './kit.fixture.ts'
import { wordTurnsGate } from '../../session/world/slotWorld.fixture.ts'
import { declared } from '../../../../sdk-core/src/modules/descriptor.fixture.ts'

/** The decals' uniforms, by their buffers' label: the view's and each decal's. */
const UNIFORM = /^Trillion3D decals (view|given)$/

/** A session of the lit quad over `decals` under a world's gate, the decals' code served at once. */
function decalSession(t: TestContext, decals = createSceneDecalStore()) {
  const gate = createDecalsGate()
  const context = { sceneDecals: decals, decalsGate: gate }
  return { ...moduleSession(t, 'decals', loadDecalCode, context), gate, decals }
}

test('the decals module is on by default, with no part', () => {
  assert.deepEqual(declared(DECALS_MODULE), ['decals', true, [], []])
})

test("the decals' word turns their world's gate and tells the world; a session opened while off is told too", (t) =>
  wordTurnsGate(t, 'decals'))

test('no word: a decal is drawn at both its points, its code fetched by the first image that holds it', async (t) => {
  const { session, served } = decalSession(t, withSign())
  await session.backend.prepare()
  assert.ok(served.asked() > 0, 'its code asked')
  await drawnUntil(session, () => decalPasses(session).emitted > 0)
  assert.ok(decalPasses(session).laid > 0, 'laid over the surfaces')
  assert.ok(decalPasses(session).emitted > 0, 'its emission added to the lit image')
})

test('off: no decal drawn, all they held given back, destroyed at once outside any frame, the decal still declared; on again, drawn again', async (t) => {
  const { session, gate, decals } = decalSession(t, withSign())
  await session.backend.prepare()
  await drawnUntil(session, () => decalPasses(session).emitted > 0)
  const uniforms = session.gpu.buffers.filter((buffer) => UNIFORM.test(buffer.label ?? ''))
  assert.ok(uniforms.length >= 2, 'the view’s uniform and the decal’s')
  const before = await stopGivesBack(session, gate, DECALS_SLOT, uniforms, () =>
    decalPasses(session),
  )
  assert.equal(decals.count, 1, 'the decal still declared')
  gate.drawn = true
  await draw(session.backend, 2)
  await drawnUntil(session, () => decalPasses(session).emitted > before.emitted)
  assert.ok(decalPasses(session).laid > before.laid, 'laid again')
  assert.ok(decalPasses(session).emitted > before.emitted, 'its emission added again')
})

test('a session whose scene holds no decal asks nothing of them and holds nothing, the module on or off', async (t) => {
  const { session, served, gate } = decalSession(t)
  await emptyAsksNothing(session, served, gate, DECALS_SLOT, () => decalPasses(session).laid)
})

test('a session opened while the decals are off fetches nothing and draws none; on, it draws them', async (t) => {
  const { session, served, gate } = decalSession(t, withSign())
  gate.drawn = false
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.deepEqual([served.asked(), decalPasses(session).laid], [0, 0], 'nothing fetched nor drawn')
  assert.equal(session.backend.releasePassSlot('decals'), false, 'nothing held')
  gate.drawn = true
  await draw(session.backend, 2)
  await drawnUntil(session, () => decalPasses(session).emitted > 0)
  assert.ok(decalPasses(session).laid > 0, 'drawn as declared')
})
