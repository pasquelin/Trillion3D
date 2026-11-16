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
import { createWorldModules } from '../../session/world/worldModules.ts'
import { draw, litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { createDecalsGate } from './world/gate.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { DECALS_SLOT } from './engine.ts'
import { decalPasses, drawnUntil, withSign } from './decalSession.fixture.ts'
import { loadDecalCode } from './kit.fixture.ts'

/** The decals' uniforms, by their buffers' label: the view's and each decal's. */
const UNIFORM = /^Trillion3D decals (view|given)$/

/** A world's modules over its decals' life (`createSlotLife`): the turns it told the world, each with
 *  the word it took. */
function worldOf(t: TestContext) {
  const gate = createDecalsGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { decals: life },
  })
  t.after(() => modules.dispose())
  return { gate, modules, told }
}

/** A session of the lit quad over `decals` under a world's gate, the decals' code served at once. */
function decalSession(t: TestContext, decals = createSceneDecalStore()) {
  const served = servedFamily('decals', loadDecalCode)
  served.open()
  const gate = createDecalsGate()
  const session = litSession({ sceneDecals: decals, decalsGate: gate })
  t.after(() => {
    session.close()
    served.restore()
  })
  return { served, gate, session, decals }
}

test('the decals module is on by default, with no part', () => {
  const { name, enabledByDefault, requires, parts } = DECALS_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['decals', true, [], []])
})

test("the decals' word turns their world's gate and tells the world; a session opened while off is told too", (t) => {
  const world = worldOf(t)
  const { enabled, by } = world.modules.page.state('decals')
  assert.deepEqual([enabled, by, world.gate.drawn, world.told], [true, 'default', true, []])
  world.modules.opened()
  world.modules.page.set('decals', false)
  world.modules.opened()
  assert.deepEqual([world.gate.drawn, world.told], [false, [false, false]])
  world.modules.page.set('decals', true)
  assert.deepEqual([world.gate.drawn, world.told], [true, [false, false, true]])
})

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
  // The module's stop, as its life writes it: the gate off, then what the session holds given back.
  gate.drawn = false
  assert.equal(DECALS_SLOT.wanted(session.rt), false, 'its code is asked no more')
  assert.equal(session.backend.releasePassSlot('decals'), true, 'what it held given back')
  assert.equal(session.backend.releasePassSlot('decals'), false, 'nothing left')
  // Stopped outside any frame, no encoder open that may name them: destroyed at once, not left
  // for a later submit (`releasePassSlot`'s `destroyRetired`).
  const destroyed = uniforms.filter((made) => session.gpu.destroyed.includes(made)).length
  assert.equal(destroyed, uniforms.length, 'gone at once, no image naming them')
  const before = decalPasses(session)
  await draw(session.backend, 3)
  assert.deepEqual(decalPasses(session), before, 'none drawn while off')
  assert.equal(decals.count, 1, 'the decal still declared')
  gate.drawn = true
  await draw(session.backend, 2)
  await drawnUntil(session, () => decalPasses(session).emitted > before.emitted)
  assert.ok(decalPasses(session).laid > before.laid, 'laid again')
  assert.ok(decalPasses(session).emitted > before.emitted, 'its emission added again')
})

test('a session whose scene holds no decal asks nothing of them and holds nothing, the module on or off', async (t) => {
  const { session, served, gate } = decalSession(t)
  await session.backend.prepare()
  await draw(session.backend, 2)
  gate.drawn = false
  assert.equal(session.backend.releasePassSlot('decals'), false, 'nothing held to give back')
  gate.drawn = true
  await draw(session.backend, 2)
  assert.deepEqual([served.asked(), decalPasses(session).laid], [0, 0])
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
