// A world whose last lamp went kept its probes, which the screen probes went on reading, and stopped
// working them: they held the light of the lamp and of no sky, and a real-time sky light that came
// after left the floor black, as a sky light taken away left it lit. The pixels' side:
// `tests/gpu/blend/runtime-sky.gpu.ts`.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { SHADOW_LIMITS, camera, quadScene } from '../backend/testScenes.fixture.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { renderWebgpuPages } from './render.ts'
import { flushWebgpuPages } from './flush.ts'
import { disposeWebgpuPages } from '../io/metrics.ts'
import { askBounce, setWebgpuBounce } from '../prepare/bounce.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { applySkyToRuntime, landSky } from '../../modules/sky/kit.fixture.ts'
import { holdSkyLight } from './skyLightHeld.ts'
import { setSkyLightSource, skyLightStateOf } from './skyLightState.ts'
import { litProbes } from '../prepare/lit.ts'
import { word } from './skyFollow.fixture.ts'
import { bounceLitImage, screenProbesCast } from '../../lighting/bounce/screen/cast.ts'

/** A sky light given by the module, of a specified cube: no capture to wait for. */
const SKY_LIGHT_WORD = {
  realTimeCapture: false,
  sourceType: 'specifiedCubemap',
  cubemap: { size: 1, texels: new Float32Array(18).fill(1) },
}
const SKY_LIGHT = word({ skyLight: SKY_LIGHT_WORD }).skyLight!

const LAMP: SceneLight = {
  id: 'sun',
  kind: 'directional',
  color: [1, 1, 1],
  intensity: 3,
  direction: [0, -1, 0],
  castsShadow: false,
}

async function world(t: TestContext) {
  const scene = quadScene()
  const { rt } = await drawnQuad({ viewport: [64, 48] }, scene, { limits: SHADOW_LIMITS })
  rt.lights.store.setView('lit')
  // The sky light given after the first image lights at once, as a sky landed (`landSky`) does.
  landSky(rt)
  t.after(async () => {
    const closing = disposeWebgpuPages(rt)
    scene.geometry.dispose()
    scene.material.dispose()
    await closing
  })
  /** Up to `count` images, or fewer once `until` answers. */
  const images = async (count: number, until = () => false) => {
    for (let k = 0; k < count && !until(); k++) {
      renderWebgpuPages(rt, camera())
      await flushWebgpuPages(rt, { image: false })
      await new Promise((settle) => setTimeout(settle))
    }
  }
  /** The probes, once rigged and the session woken for them (`wakeForRig`): a rig owed after the first image draws the off image
   *  until they stand. */
  const rigged = async () => {
    await images(40, () => !!rt.bounce.probes && !rt.bounce.waking)
    assert.ok(rt.bounce.probes, `it rigs them: ${rt.bounce.reason}`)
    return rt.bounce.probes
  }
  /** A few images draw, and no probe is made. */
  const rigsNothing = async () => {
    await images(6)
    assert.equal(rt.bounce.probes, undefined)
    assert.equal(rt.bounce.pending, undefined)
  }
  const asked = () => rt.run.gate.resourcesChanged(CAUSE.bounceSwitched)
  return { rt, scene, images, rigged, rigsNothing, asked }
}

test('a world that loses its last lamp goes on working its probes: they restart, and let go of the lamp', async (t) => {
  const { rt, images, rigged, asked } = await world(t)
  rt.lights.store.add(LAMP)
  const probes = await rigged()
  await images(3)
  const restart = t.mock.method(probes, 'restart'),
    encode = t.mock.method(probes, 'encode')
  rt.lights.store.remove(LAMP.id)
  await images(3)
  assert.equal(restart.mock.callCount(), 1, 'the lamp gone is a change of the light they hold')
  assert.ok(encode.mock.callCount() > 0, 'they are traced with no lamp')
  assert.equal(rt.bounce.sunColour, 0, 'the sun they followed is gone')
  // The sky light's own light moving is a change of the light they hold too.
  rt.bounce.skyEpoch++
  asked()
  await images(1)
  assert.equal(restart.mock.callCount(), 2)
  // Switched off with no lamp, an image lets go of what it worked, as with one.
  setWebgpuBounce(rt, false)
  rt.bounce.probesUpdated = 7
  await images(1)
  assert.equal(rt.bounce.probesUpdated, 0)
  setWebgpuBounce(rt, true)
  // A view of no light does not reach them, an image drawn all the same: it would let go of what the view it draws beside holds.
  rt.views.active.overrides = { ...rt.views.active.overrides, lighting: false }
  rt.bounce.probesUpdated = 7
  asked()
  renderWebgpuPages(rt, camera())
  assert.equal(rt.run.frameHeld, false, 'the image is drawn')
  assert.equal(rt.bounce.probesUpdated, 7)
  await flushWebgpuPages(rt, { image: false })
})

test('a world with neither lamp nor sky light makes no probes and casts no screen probe', async (t) => {
  const { rt, rigsNothing } = await world(t)
  await rigsNothing()
  assert.equal(screenProbesCast(rt), false)
  assert.equal(
    bounceLitImage(rt),
    false,
    'nor what reads them: the vectors, the translucency volume',
  )
})

// The census hears a surface that comes to give light where it marked the emission layer already (a negative factor gives none).
test('a surface that comes to give light rigs the probes as a lamp does', async (t) => {
  const { rt, scene, rigsNothing, rigged } = await world(t)
  scene.material.emissive = [-0.5, 0, 0]
  surfaceWritten(scene.material)
  await rigsNothing()
  assert.equal(rt.vis.shadeCensus?.emits, true, 'it marks the layer')
  scene.material.emissive = [0.5, 0.5, 0.5]
  surfaceWritten(scene.material)
  await rigged()
})

// Lumen has no lamp term: a sky light alone lit every pixel unoccluded, and a world's image hung on whether it had once a lamp.
test('a sky light that lights the world rigs the probes as a lamp does', async (t) => {
  const { rt, rigged } = await world(t)
  applySkyToRuntime(rt, word({ skyLight: SKY_LIGHT_WORD }), {} as never)
  assert.equal(screenProbesCast(rt), true)
  // Before the image that carries it is encoded: none is drawn while the probes are made.
  askBounce(rt, rt.gpu.device!)
  assert.ok(rt.bounce.pending, `rigged at the frame's entry: ${rt.bounce.reason}`)
  await rigged()
  holdSkyLight(rt, undefined)
  assert.equal(screenProbesCast(rt), true, 'gone, what it rigged stays')
})

test('a view of no light rigs nothing for a sky light', async (t) => {
  const { rt, rigsNothing } = await world(t)
  holdSkyLight(rt, SKY_LIGHT)
  rt.views.active.overrides = { ...rt.views.active.overrides, lighting: false }
  await rigsNothing()
})

// Held at the frame's entry, before the image follows the sky: it asks the rig, which stays, by the settings the page wrote.
test('a sky light the quality settings leave no light to rigs nothing', async (t) => {
  const { rt, rigsNothing } = await world(t)
  Object.assign(rt.context, { skyLightIntensityScale: 0 })
  applySkyToRuntime(rt, word({ skyLight: SKY_LIGHT_WORD }), {} as never)
  askBounce(rt, rt.gpu.device!)
  assert.equal(rt.bounce.pending, undefined)
  await rigsNothing()
})

test('a sky light of no light rigs nothing: it would cost the frames and light no pixel', async (t) => {
  const { rt, rigsNothing } = await world(t)
  holdSkyLight(rt, word({ skyLight: { ...SKY_LIGHT_WORD, intensity: 0 } }).skyLight!)
  assert.equal(screenProbesCast(rt), false)
  await rigsNothing()
})

test('a sky light that will never have a cube rigs nothing: no cube given, or the scene of a static one, which is baked', async (t) => {
  for (const light of [
    { realTimeCapture: false, sourceType: 'specifiedCubemap' },
    { realTimeCapture: false, sourceType: 'capturedScene', mobility: 'static' },
  ]) {
    const { rt, rigsNothing } = await world(t)
    holdSkyLight(rt, word({ skyLight: light }).skyLight!)
    assert.equal(screenProbesCast(rt), false, JSON.stringify(light))
    await rigsNothing()
  }
})

test('a view that reads no sky light rigs nothing for it', async (t) => {
  const { rt, rigsNothing } = await world(t)
  holdSkyLight(rt, SKY_LIGHT)
  rt.views.active.overrides = { ...rt.views.active.overrides, skyLighting: false }
  assert.equal(screenProbesCast(rt), false)
  await rigsNothing()
})

test('a rig refused casts no screen probe: the sky keeps its occlusion, no pool would answer', async (t) => {
  const { rt } = await world(t)
  holdSkyLight(rt, SKY_LIGHT)
  assert.equal(screenProbesCast(rt), true)
  rt.bounce.reason = 'bounce unavailable: refused'
  assert.equal(screenProbesCast(rt), false)
  assert.equal(bounceLitImage(rt), false)
})

test('the bounce switched off says so for a sky light as for a lamp, and rigs once on again', async (t) => {
  const { rt, images, rigged } = await world(t)
  setWebgpuBounce(rt, false)
  holdSkyLight(rt, SKY_LIGHT)
  await images(3)
  assert.match(rt.bounce.reason ?? '', /switched off/)
  assert.equal(rt.bounce.probes, undefined)
  setWebgpuBounce(rt, true)
  await rigged()
})

// The reference allows no global illumination in a capture's view. The faces hold a black sky, and would trace it
// into the probes, and show in the cube the bounce of the cube before.
test('a capture of the scene with no lamp neither works the probes nor reads them', async (t) => {
  const { rt, images, rigged, asked } = await world(t)
  holdSkyLight(rt, SKY_LIGHT)
  const probes = await rigged()
  const track = t.mock.method(probes, 'track')
  const main = rt.views.active.overrides
  rt.views.active.overrides = { ...main, skyLighting: false, reflectionCapture: true }
  assert.equal(litProbes(rt), undefined)
  assert.equal(screenProbesCast(rt), false)
  asked()
  await images(1)
  assert.equal(track.mock.callCount(), 0, 'its eye does not move their levels')
  // A lamp's world draws its captures as it did.
  rt.lights.store.add(LAMP)
  assert.equal(litProbes(rt), probes)
  rt.lights.store.remove(LAMP.id)
  rt.views.active.overrides = main
  assert.equal(litProbes(rt), probes)
})

// A relight gives the sky again, as the exposure moves: restarting on that left a world whose exposure moves never still.
test('a sky light given again as it was is no change; another light is, whatever moved of what the rays read', async (t) => {
  const { rt } = await world(t)
  const cube = { label: 'cube' } as GPUTexture
  const light = { part: SKY_LIGHT, position: [0, 0, 0] as const, cubemap: cube }
  setSkyLightSource(rt, light)
  const moves = (source: Parameters<typeof setSkyLightSource>[1], moved: number, what: string) => {
    const before = rt.bounce.skyEpoch
    setSkyLightSource(rt, source)
    assert.equal(rt.bounce.skyEpoch - before, moved, what)
  }
  moves({ ...light }, 0, 'given again')
  const other = (skyLight: object) =>
    word({ skyLight: { ...SKY_LIGHT_WORD, ...skyLight } }).skyLight!
  moves({ ...light, part: other({ intensity: 0.5 }) }, 1, 'dimmed')
  moves({ ...light }, 1, 'as it was')
  moves({ ...light, part: other({ color: [1, 0, 0] }) }, 1, 'tinted')
  moves({ ...light }, 1, 'as it was')
  moves({ ...light, part: other({ sourceType: 'capturedScene' }) }, 1, 'another source')
  moves({ ...light }, 1, 'as it was')
  moves(
    { ...light, part: other({ lowerHemisphereColor: [1, 0, 0] }) },
    1,
    'another lower hemisphere',
  )
  moves({ ...light }, 1, 'as it was')
  moves({ ...light, part: other({ lowerHemisphereIsSolidColor: true }) }, 1, 'a solid hemisphere')
  moves({ ...light }, 1, 'as it was')
  moves({ ...light, clouds: {} as never }, 1, 'clouds in its cube')
  moves({ ...light }, 1, 'as it was')
  moves({ part: SKY_LIGHT, position: light.position }, 1, 'its cube taken away')
  moves({ ...light }, 1, 'its cube back')
  const blend = (fraction: number) => ({ destination: cube, fraction, scale: 1 })
  moves({ ...light, blend: blend(0.25) }, 1, 'a blend')
  moves({ ...light, blend: blend(0.25) }, 0, 'the same blend')
  moves({ ...light, blend: blend(0.5) }, 1, 'a blend that moves')
  moves(undefined, 1, 'gone')
})

// A capture can land long after the probes began: their series closed on what they traced before it.
test('a cube that lands tells the probes they traced the one before it', async (t) => {
  const { rt, images, rigged, asked } = await world(t)
  const device = rt.gpu.device!
  const cube = () =>
    device.createTexture({
      size: [2, 2, 6],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
  const light = { part: SKY_LIGHT, position: [0, 0, 0] as const }
  setSkyLightSource(rt, { ...light, cubemap: cube() })
  const probes = await rigged()
  const state = skyLightStateOf(rt)
  await images(40, () => (asked(), !!state.capture?.read()))
  assert.ok(state.capture?.read(), 'the cube is made')
  await images(1)
  const restart = t.mock.method(probes, 'restart')
  // Of the same colour: only its landing says it.
  setSkyLightSource(rt, { ...light, cubemap: cube() })
  asked()
  const resources = rt.run.gate.revisions.resources
  await images(2)
  assert.ok(restart.mock.callCount() > 0, 'the other cube lands, and the probes begin again')
  assert.ok(rt.run.gate.revisions.resources > resources, 'a still world draws for it')
})
