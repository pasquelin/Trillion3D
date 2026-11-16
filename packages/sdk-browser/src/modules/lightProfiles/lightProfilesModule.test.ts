// The light profiles are a module, on by default: a world that says nothing draws its profiled lamps
// as it always did. Off, every lamp shines as one with no profile — the image a scene that names none
// draws —: no profile file asked of the cache, no atlas made, the lit programs asked as for such a
// scene; the stop gives back every lamp's slice, the atlas (retired, destroyed at once outside a
// frame) and the profiles read, and the start makes them again. The profiles draw no pass of their
// own, so the module's life has the session follow its word (`Engine.followLightProfiles`); a
// session opened while it is off is told so and makes nothing.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { LIGHT_PROFILES_MODULE } from '../../../../sdk-core/src/modules/lightProfiles/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { draw, litSession, turn } from '../../frame/slots/passSlot.fixture.ts'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'
import { pickKeyOf } from '../../frame/prepare/contractLight.ts'
import { followLightProfiles, profiledLights } from './frame.ts'
import { PROFILE_SIDE } from './profileCodec.ts'
import { createLightProfilesGate } from './world/engine.ts'
import type { LightProfileReader } from './file/engine.ts'

/** A spot that names the profile `lamp-profile`, as a cache's record names one. */
const PROFILED: SceneLight = {
  id: 'lamp',
  kind: 'spot',
  position: [0, 3, 0],
  range: 10,
  color: [1, 1, 1],
  castsShadow: false,
  direction: [0, -1, 0],
  outerConeAngle: 0.6,
  iesProfile: 'lamp-profile',
  emitterAxis: [0, 0, 1],
}

type Session = ReturnType<typeof litSession>

/** The atlases `session`'s device made and has not destroyed. */
const atlases = ({ gpu }: Session) =>
  gpu.textures.filter(
    (made) => made.label === 'light profile atlas' && !gpu.destroyed.includes(made),
  ).length

/** The slice the profiled spot of `session` holds in the atlas, −1 for none. */
const sliceOf = ({ rt }: Session) => {
  const { store } = rt.lights
  return store.lightProfileSliceOf(store.ids.indexOf(PROFILED.id))
}

/** A cache's reader that answers each profile at once. */
const ANSWERED: LightProfileReader = () =>
  Promise.resolve({ texels: new Uint16Array(PROFILE_SIDE * PROFILE_SIDE) })

/** The lit quad under the sun with the profiled spot, its world's modules over the profiles' life
 *  (`createSlotLife`), told as a world tells its open session — `session`, once opened — to follow
 *  the word; the cache's reader, `read`, counts the profiles it is asked (`reads`). */
function profiledWorld(t: TestContext, read = ANSWERED) {
  const gate = createLightProfilesGate()
  const followed: boolean[] = []
  let reads = 0
  let session: Session | undefined
  const life = createSlotLife(gate, () => {
    if (session) followed.push(session.backend.followLightProfiles())
  })
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, lightProfiles: life })
  t.after(async () => {
    modules.dispose()
    await session?.close()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const sceneLights = createSceneLightStore()
    sceneLights.add(SUN)
    sceneLights.add(PROFILED)
    session = litSession({
      sceneLights,
      lightProfilesGate: gate,
      lightProfileFile: (id, signal) => {
        reads++
        return read(id, signal)
      },
    })
    modules.opened()
    return session
  }
  return { gate, followed, modules, open, reads: () => reads }
}

/** `count` images drawn, the profiles' reads settled between them. */
async function settle(session: Session, count = 4) {
  for (let image = 0; image < count; image++) {
    await draw(session.backend, 1)
    await turn()
  }
}

test('the light profiles module is on by default, with no part; their settings are its own', () => {
  const { name, enabledByDefault, requires, parts } = LIGHT_PROFILES_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['lightProfiles', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.lightProfile, 'lightProfiles')
})

test("the profiles' word turns their world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createLightProfilesGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, lightProfiles: life })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('lightProfiles')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('lightProfiles', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('lightProfiles', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('off, the lit programs count no profiled lamp', () => {
  const gate = createLightProfilesGate()
  const rt = {
    context: { lightProfilesGate: gate },
    lights: { store: { profiled: 2 } },
  } as unknown as WebgpuPagesRuntime
  assert.equal(profiledLights(rt), 2)
  gate.drawn = false
  assert.equal(profiledLights(rt), 0, 'asked as a scene that names none')
})

test('the start asks an image only where a lamp names a profile', () => {
  const rt = {
    context: { lightProfilesGate: createLightProfilesGate() },
    lights: { store: { profiled: 0 } },
  } as unknown as WebgpuPagesRuntime
  assert.equal(followLightProfiles(rt), false, 'nothing to wear: the image cannot change')
  Object.assign(rt.lights.store, { profiled: 1 })
  assert.equal(followLightProfiles(rt), true, 'a lamp wears one again')
})

test('on: the profile read and worn; off: every slice, the atlas and the profiles given back, none asked nor made; on again: worn', async (t) => {
  const world = profiledWorld(t)
  const session = world.open()
  await session.backend.prepare()
  await settle(session)
  assert.equal(world.reads(), 1, 'the profile read from the cache')
  assert.equal(atlases(session), 1, 'its atlas made')
  assert.ok(sliceOf(session) >= 0, 'the lamp wears it')
  assert.equal(pickKeyOf(session.rt).profileless, false, 'its lit program reads the profiles')
  world.modules.page.set('lightProfiles', false)
  assert.deepEqual(world.followed, [true], 'followed once, holding them')
  assert.equal(atlases(session), 0, 'the atlas given back')
  assert.equal(sliceOf(session), -1, 'the lamp shines as one with none')
  assert.equal(session.rt.lights.lightProfile, undefined, 'the profiles read let go')
  assert.equal(pickKeyOf(session.rt).profileless, true, 'the lit program of a scene with none')
  await settle(session)
  assert.deepEqual([world.reads(), atlases(session), sliceOf(session)], [1, 0, -1], 'off: none')
  world.modules.page.set('lightProfiles', true)
  await settle(session)
  assert.deepEqual(world.followed, [true, true], 'the start followed, its views drawn again')
  assert.equal(world.reads(), 2, 'back on: read again')
  assert.equal(atlases(session), 1, 'back on: an atlas made again')
  assert.ok(sliceOf(session) >= 0, 'back on: worn again')
  assert.equal(pickKeyOf(session.rt).profileless, false, 'back on: read by the lit program')
})

test('a profile read under way at the stop is aborted and its end told nowhere; back on, it is read again', async (t) => {
  const signals: AbortSignal[] = []
  // A cache whose read ends only when its asker aborts it.
  const world = profiledWorld(t, (_id, signal) => {
    signals.push(signal!)
    return new Promise((_, refuse) => signal!.addEventListener('abort', () => refuse(signal!.reason)))
  })
  const session = world.open()
  const failed = t.mock.method(session.rt.diag, 'diagnosticFailure', () => {})
  await session.backend.prepare()
  await settle(session, 2)
  assert.deepEqual([signals.length, signals[0]?.aborted], [1, false], 'asked once, under way')
  world.modules.page.set('lightProfiles', false)
  assert.equal(signals[0].aborted, true, 'the read under way aborted')
  await settle(session, 2)
  const told = failed.mock.calls.filter(({ arguments: [code] }) => code === 'light-profile-failed')
  assert.equal(told.length, 0, 'its end told nowhere')
  world.modules.page.set('lightProfiles', true)
  await settle(session, 2)
  assert.deepEqual([signals.length, signals[1]?.aborted], [2, false], 'back on: asked anew')
})

test('a session opened after the stop honours it from its first image: nothing asked, nothing made', async (t) => {
  const world = profiledWorld(t)
  world.modules.page.set('lightProfiles', false)
  const session = world.open()
  assert.deepEqual(world.followed, [false], 'told as it opened, holding nothing')
  await session.backend.prepare()
  await settle(session)
  assert.deepEqual([world.reads(), atlases(session), sliceOf(session)], [0, 0, -1])
  assert.equal(profiledLights(session.rt), 0, 'its programs asked as for a scene that names none')
})

test("a world's word on the light profiles has its open session follow it, no other module's release", (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  const said = told.said.length
  world.modules.set('lightProfiles', false)
  assert.deepEqual(told.said.slice(said), ['lightProfiles'], 'the stop followed, nothing else')
  const frames = told.frames
  world.modules.set('lightProfiles', true)
  assert.deepEqual(told.said.slice(said), ['lightProfiles', 'lightProfiles'], 'the start too')
  assert.equal(told.frames, frames + 1, 'an image asked')
})

test('a session opened while the light profiles are off and held nothing is asked no image', (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  told.held = false
  const said = told.said.length
  world.modules.set('lightProfiles', false)
  opened()
  // The modules off by default (the path tracing, the sampled lighting) are told as it opens too.
  const followed = told.said.slice(said).filter((name) => name === 'lightProfiles')
  assert.deepEqual([followed.length, told.frames], [1, 0])
})
