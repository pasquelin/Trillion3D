// Each system the debug panel turns off encodes none of its passes, never only hides them: its
// module's word off (`world.modules`, the gate a session reads) or its setting off, a session of
// every system drawn (`systemsSession.fixture.ts`). The three settings a system had no off switch
// for — the lights (`directLights`), the surface atlas (`surfaceAtlasOn`) and the local exposure
// (`localExposure`) — are turned off and on again in a session already drawing, as the panel turns
// them. The ambient occlusion, the fog, the subsurface scattering, the depth of field and the traced
// translucency are proved by their own modules' tests and the translucency's
// (`ambientOcclusionModule.test.ts`, `fogModule.test.ts`, `subsurfaceModule.test.ts`,
// `effectsModule.test.ts`, `stageInputs.test.ts`): their scenes are their own.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { EngineContext } from '../session/engine/types.ts'
import { surfaceAtlasBusy } from '../lighting/surfaceAtlas/frame.ts'
import {
  effectsOff,
  SYSTEM_PASSES,
  systemsSession,
  type SystemName,
} from './systemsSession.fixture.ts'

/** The images a session draws before its passes are counted: every system's code landed. */
const IMAGES = 10

/** A module's word off, as the world writes it into the gate its sessions read. */
const OFF = () => ({ drawn: false })

/** How each system is turned off: the settings and the context its session opens with. */
const SWITCHED_OFF: Record<SystemName, [Record<string, unknown>, Partial<EngineContext>]> = {
  lights: [{ directLights: false }, {}],
  shadows: [{}, { shadowsGate: OFF() }],
  bounce: [{}, { bounceGate: OFF() }],
  surfaceAtlas: [{ surfaceAtlasOn: false }, {}],
  reflections: [{}, { reflectionsGate: OFF() }],
  cubeCaptures: [{}, { cubeCapturesGate: OFF() }],
  antialiasing: [{}, { temporalAntialiasing: 'off' }],
  atmosphere: [{ atmosphereOn: false, cloudsOn: false }, {}],
  lightShafts: [{ lightShafts: false }, {}],
  bloom: [{}, { effectsGate: effectsOff('bloom') }],
  motionBlur: [{}, { effectsGate: effectsOff('motionBlur') }],
  localExposure: [{ localExposure: false }, {}],
}

const SYSTEMS = Object.keys(SYSTEM_PASSES) as SystemName[]

/** The session of every system under `settings` and `context`, drawn, closed after `t`. */
async function drawn(t: TestContext, settings = {}, context: Partial<EngineContext> = {}) {
  const session = await systemsSession(settings, context)
  t.after(() => session.close())
  await session.draw(IMAGES)
  return session
}

test('every system on: each encodes its passes', async (t) => {
  const session = await drawn(t)
  for (const system of SYSTEMS) assert.ok(session.passes(system) > 0, system)
})

for (const system of SYSTEMS)
  test(`${system} off: none of its passes is encoded`, async (t) => {
    const [settings, context] = SWITCHED_OFF[system]
    const session = await drawn(t, settings, context)
    assert.equal(session.passes(system), 0)
  })

/** The three settings the engine gained, each written off then on again into a session drawing. */
const LIVE: [SystemName, string][] = [
  ['lights', 'directLights'],
  ['surfaceAtlas', 'surfaceAtlasOn'],
  ['localExposure', 'localExposure'],
]

for (const [system, field] of LIVE)
  test(`${field} turned off while drawing encodes none of its passes; on again, it does`, async (t) => {
    const session = await drawn(t)
    session.write({ [field]: false })
    // The image that reads the write may still close what the one before began.
    await session.draw(1)
    const off = session.mark()
    await session.draw(IMAGES)
    assert.equal(session.passes(system, off), 0, 'off: none')
    session.write({ [field]: true })
    const on = session.mark()
    await session.draw(IMAGES)
    assert.ok(session.passes(system, on) > 0, 'on again: encoded')
  })

/** The probes' restarts of `session` from now on, counted on its probes as they stand. */
function restartsOf(session: Awaited<ReturnType<typeof systemsSession>>) {
  const probes = session.rt.bounce.probes!
  const restart = probes.restart.bind(probes)
  const counted = { restarts: 0 }
  probes.restart = () => {
    counted.restarts++
    restart()
  }
  return counted
}

test('the lights turned off or on restart the probes and settle the atlas again: no bounce of a light gone stays', async (t) => {
  const session = await drawn(t)
  const counted = restartsOf(session)
  const lighting = session.rt.surfaceAtlas!.lighting!
  const before = lighting.epoch
  session.write({ directLights: false })
  await session.draw(2)
  assert.equal(counted.restarts, 1, 'off: the probes traced again')
  assert.notEqual(lighting.epoch, before, "off: the atlas's light settles again")
  assert.equal(session.rt.bounce.sunColour, 0, 'off: no sun lights the probes')
  const off = lighting.epoch
  session.write({ directLights: true })
  await session.draw(2)
  assert.equal(counted.restarts, 2, 'on again: traced again')
  assert.notEqual(lighting.epoch, off, 'on again: settles again')
})

test('the surface atlas turned off or on restarts the probes, whose rays read it; on again, a still view draws until it is made', async (t) => {
  const session = await drawn(t)
  const counted = restartsOf(session)
  session.write({ surfaceAtlasOn: false })
  await session.draw(2)
  assert.equal(counted.restarts, 1, 'off: the probes traced again')
  session.write({ surfaceAtlasOn: true })
  await session.draw(1)
  // The image that read the write asked the atlas for the next: a still view draws it.
  assert.equal(surfaceAtlasBusy(session.rt), true, 'asked, not made yet: the next image is drawn')
  await session.draw(1)
  assert.equal(counted.restarts, 2, 'on again: traced again')
})

// A page captured after the probes traced it — an emitter's, as the compiles of a cold start fall — was read black, and a series
// closed on that held it for good: the floor before an emissive panel opened lit at 135 one run, at 2.7 the next
// (`tests/gpu/bounce/emissive-bounce.gpu.ts`).
test("the atlas's light reaching its end restarts the probes, whose rays read it, once", async (t) => {
  const session = await drawn(t)
  const lighting = session.rt.surfaceAtlas!.lighting!
  for (let at = 0; at < 200 && lighting.settle > 0; at++) await session.draw(1)
  assert.equal(lighting.settle, 0, "the atlas's light settled")
  await session.draw(1)
  const counted = restartsOf(session)
  await session.draw(2)
  assert.equal(counted.restarts, 0, 'nothing moved: the series stays closed')
  lighting.lightSettled++
  await session.draw(1)
  assert.equal(counted.restarts, 1, 'the pages took their final light after the trace')
  await session.draw(2)
  assert.equal(counted.restarts, 1, 'once')
})
