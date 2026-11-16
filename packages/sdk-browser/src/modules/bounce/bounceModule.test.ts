// The light that bounces is a module, on by default, a switch over the `bounce` switch and the screen
// probes' settings: a world that says nothing bounces as it always did — the code fetched as the
// preparation starts, the probes rigged at the first image with a lamp —, and the host's word still
// decides while the module runs. Off, the session's word on the bounce reads off (`wanted`, the
// module's word read live) — the image of `bounce: false` —, the row wants no image and the code is
// called by none; the stop gives back what `bounce: false` keeps — the probes and their caches, the
// screen probes —, through the retire list, destroyed at once outside a frame. A turn of the word is
// told to the world (`turned`, which a world binds to its open session's release and image,
// `slotTurned`), and a session opened while the module is off is told so, as a stop is, fetches no
// code and bounces nothing. Turned on after the first image, the images are drawn as the module off's
// until the code rigged the probes again — never an image bouncing with no probe, no frame held —,
// then bounce, told once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BOUNCE_MODULE } from '../../../../sdk-core/src/modules/bounce/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { draw, settleImages } from '../../frame/slots/passSlot.fixture.ts'
import { runtime } from '../../frame/slots/passSlotRun.fixture.ts'
import { createWebgpuBounceState } from '../../frame/backend/state/bounce.ts'
import { createBounceGate } from './world/engine.ts'
import { BOUNCE_SLOT, bounceCode } from './engine.ts'
import { bouncedWorld, held, holdCompile, untilRigged } from './bouncedWorld.fixture.ts'
import { releaseReservoirGather } from './reservoirGather/frame.ts'

test("the bounce module is on by default, with no part; the translucency volume's settings are its own, the screen probes' no module's", () => {
  const { name, enabledByDefault, requires, parts } = BOUNCE_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['bounce', true, [], []])
  const { translucencyGi, indirectLight } = MODULE_SETTING_FAMILIES
  assert.deepEqual([translucencyGi, indirectLight], ['bounce', undefined])
})

test("the bounce's word turns its world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createBounceGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { bounce: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('bounce')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('bounce', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('bounce', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test("the session's word reads the module's live, over the host's; one opened while off wakes for its code", () => {
  const gate = { drawn: true }
  const bounce = createWebgpuBounceState(true, { bounceGate: gate })
  assert.deepEqual([bounce.wanted, bounce.waking], [true, false], 'a world that says nothing')
  gate.drawn = false
  assert.equal(bounce.wanted, false, 'the module off, read live')
  gate.drawn = true
  bounce.asked = false
  assert.equal(bounce.wanted, false, "the host's word off, the module on")
  assert.equal(createWebgpuBounceState(true, {}).wanted, true, 'a session no world opened')
  const late = createWebgpuBounceState(true, { bounceGate: { drawn: false } })
  assert.equal(late.waking, true, 'opened while off')
  const started = createWebgpuBounceState(true, { bounceGate: gate })
  started.waking = true
  assert.equal(started.wanted, false, 'the module on, waking for its code: the off image')
  const refused = createWebgpuBounceState(true, {})
  refused.reason = 'bounce unavailable: the device refused the pool'
  assert.equal(
    refused.wanted,
    false,
    'probes refused: the off image, a bounce that will never come',
  )
})

test("the row wants the code on the host's word while the module runs; the code is read by none while off", () => {
  const gate = { drawn: true }
  const asked = (context: Record<string, unknown>) =>
    Object.assign(runtime(true, context), { bounce: { asked: true, wanted: true } })
  assert.equal(BOUNCE_SLOT.wanted(asked({ bounceGate: gate })), true, 'the module on')
  gate.drawn = false
  assert.equal(BOUNCE_SLOT.wanted(asked({ bounceGate: gate })), false, 'off: no code fetched')
  assert.equal(bounceCode({ context: { bounceGate: gate } } as never), undefined, 'none read')
})

test('on: the probes rigged; off: all given back, nothing rigged; on again: drawn as off until the probes stand, then bounced', async (t) => {
  const world = bouncedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await untilRigged(session)
  const on = held(session)
  assert.deepEqual([on.rigged, on.resources > 0], [true, true], 'the probes rigged')
  world.modules.page.set('bounce', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.deepEqual(held(session), { resources: 0, rigged: false, screen: false, wanted: false })
  await draw(session.backend, 3)
  assert.deepEqual(held(session), { resources: 0, rigged: false, screen: false, wanted: false })
  world.modules.page.set('bounce', true)
  const { bouncedBare, waited } = await untilRigged(session)
  assert.deepEqual([bouncedBare, waited], [[], []], 'drawn as off until the probes stood')
  await settleImages(session, 1)
  assert.deepEqual([held(session).rigged, held(session).wanted], [true, true], 'bounced again')
})

test('a stop while the probes are rigged keeps nothing of them once they land', async (t) => {
  const world = bouncedWorld(t)
  const session = world.open()
  const land = holdCompile(session, 'clearWork')
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 1)
  const { bounce } = session.rt
  assert.ok(bounce.pending && !bounce.probes, `the rig under way: ${bounce.reason}`)
  world.modules.page.set('bounce', false)
  land()
  await settleImages(session, 4)
  assert.deepEqual(held(session), { resources: 0, rigged: false, screen: false, wanted: false })
})

test('a session opened after the stop is told so, fetches no code and bounces nothing from its first image', async (t) => {
  const world = bouncedWorld(t)
  world.modules.page.set('bounce', false)
  const session = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual(held(session), { resources: 0, rigged: false, screen: false, wanted: false })
})

test('the module on, the bounce switched off by the host: no code fetched, nothing rigged, as `bounce: false` always drew', async (t) => {
  const world = bouncedWorld(t, { bounce: false })
  const session = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([held(session).rigged, held(session).wanted], [false, false])
})

test('opened with the module off, turned on after its first image: the code fetched, no frame held, drawn as off until the probes stand, then bounced', async (t) => {
  const world = bouncedWorld(t)
  world.modules.page.set('bounce', false)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  world.modules.page.set('bounce', true)
  const { bouncedBare, waited } = await untilRigged(session)
  assert.ok(world.served.asked() > 0, 'the code fetched once the module started')
  assert.deepEqual([bouncedBare, waited], [[], []], 'drawn as off until the probes stood')
  await settleImages(session, 1)
  assert.deepEqual([held(session).rigged, held(session).wanted], [true, true], 'then bounced')
})

test("the session's close gives back the probes and their caches through the bounce's release, each once", async (t) => {
  const world = bouncedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await untilRigged(session)
  assert.ok(held(session).resources > 0, 'the probes rigged')
  // Its disposal never throws: the world's own close after the test finds nothing left.
  session.backend.dispose()
  assert.equal(held(session).resources, 0, 'all given back')
  const destroyed = session.gpu.destroyed.filter(({ label }) =>
    /bounce|radiance cache/.test(label ?? ''),
  )
  assert.equal(new Set(destroyed).size, destroyed.length, 'none destroyed twice')
})

test("the stop gives back the reservoirs' gather of a view they gather", async (t) => {
  const world = bouncedWorld(t, {
    finalGatherMethod: 'reservoirs',
    screenProbeSceneTraces: true,
    screenProbeHardwareRayTracing: true,
  })
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await untilRigged(session)
  await settleImages(session, 2)
  const gathering = held(session)
  // No screen probe cast: the reservoirs gather the bounced image's pixels in their place.
  assert.deepEqual([gathering.wanted, gathering.screen], [true, false], 'the reservoirs gather')
  world.modules.page.set('bounce', false)
  assert.equal(releaseReservoirGather(session.rt.gpu), false, 'none left: the stop gave it back')
})
