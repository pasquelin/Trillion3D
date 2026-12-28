// The big change of the lighting the bounce follows (`globalLighting.ts`): the colour of the sun and of the sky light measured against the last
// image's, and what a change of more than four times, up or down, asks of the probes; the sky light's
// as it gives it, a backdrop's intensity as the light's own (`effectiveSkyLightColor`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SKY_QUALITY } from '../../../../sdk-core/src/modules/sky/engine.ts'
import { resolveSkyLight } from '../../../../sdk-core/src/modules/sky/kit.fixture.ts'
import { setSkyLightSource, type SkyLightSource } from '../render/skyLightState.ts'
import { followGlobalLighting } from './globalLighting.ts'

/** A store of lights as the declared records hold them. */
function storeOf(lights: Record<string, unknown>[]) {
  const records = new Map(lights.map((light, at) => [`l${at}`, light]))
  return { ids: [...records.keys()], light: (id: string) => records.get(id) as never }
}

/** The runtime of an image whose last sun colour was `sunColour`, lit by `lights`, followed once: the colour the bounce keeps and whether the probes were discarded. */
function followed(sunColour: number, lights: Record<string, unknown>[]) {
  const rt = {
    bounce: {
      sunColour,
      skyColour: 0,
      historyLost: false,
    },
    context: {},
    lights: { store: storeOf(lights), lampsOn: true },
  }
  let discarded = 0
  followGlobalLighting(rt as never, { discard: () => discarded++ })
  return { kept: rt.bounce.sunColour, discarded: discarded === 1, lost: rt.bounce.historyLost }
}

test('a colour changes greatly when it grows or shrinks by more than four times, or appears or goes', () => {
  const changesTo = (before: number, now: number) =>
    followed(before, now > 0 ? [{ kind: 'directional', color: [1, 1, 1], intensity: now }] : [])
      .discarded
  assert.equal(changesTo(1, 4), false, 'four times: not more')
  assert.equal(changesTo(1, 4.01), true)
  assert.equal(changesTo(4, 1), false)
  assert.equal(changesTo(4.01, 1), true)
  assert.equal(changesTo(2, 2), false)
  assert.equal(changesTo(0, 0), false, 'no light, no light')
  assert.equal(changesTo(0, 0.5), true, 'a light appears')
  assert.equal(changesTo(0.5, 0), true, 'a light goes')
})

test('a light begun anew is a great change of it once, whatever the sun and the sky did', () => {
  // The first image of a reference's hold (`restartLight`), at a light that stands.
  const bounce = { sunColour: 0, skyColour: 0, historyLost: false, anew: true }
  let discarded = 0
  const follow = () =>
    followGlobalLighting(
      { bounce, context: {}, lights: { store: storeOf([]), lampsOn: true } } as never,
      { discard: () => discarded++ },
    )
  follow()
  assert.deepEqual([bounce.historyLost, discarded], [true, 1])
  follow()
  assert.deepEqual([bounce.historyLost, discarded], [false, 1], 'the next image reads its history')
})

test('the sun is the first directional light that gives indirect light: its greatest channel times its intensity, untinted by the air', () => {
  const sun = { kind: 'directional', color: [1, 0.5, 0.25], intensity: 3 }
  const point = { kind: 'point', color: [1, 1, 1], intensity: 50 }
  assert.equal(followed(0, []).kept, 0)
  assert.equal(followed(0, [point]).kept, 0)
  assert.equal(followed(0, [point, sun]).kept, 3)
  const noIndirect = { ...sun, indirectLightingIntensity: 0 }
  assert.equal(
    followed(0, [noIndirect, { ...sun, color: [0.5, 2, 0], intensity: 2 }]).kept,
    4,
    'one that gives no indirect light is passed over',
  )
})

test('a big change of the sun’s colour discards the probes, once, where the setting allows; the colours are kept either way', () => {
  const sunWith = (intensity: number) =>
    storeOf([{ kind: 'directional', color: [1, 1, 1], intensity }])
  const run = (propagate: boolean) => {
    const rt = {
      bounce: {
        sunColour: 0,
        skyColour: 0,
        historyLost: false,
      },
      context: { surfaceAtlasPropagateGlobalLightingChange: propagate },
      lights: { store: sunWith(1), lampsOn: true },
    }
    let discarded = 0
    const probes = { discard: () => discarded++ }
    const follow = (intensity: number) => {
      rt.lights.store = sunWith(intensity)
      followGlobalLighting(rt as never, probes)
      return discarded
    }
    return { rt, follow }
  }
  const on = run(true)
  assert.equal(on.follow(1), 1, 'the sun appears')
  assert.equal(on.rt.bounce.historyLost, true, 'the view probes read no history in that image')
  assert.equal(on.follow(1.5), 1, 'a small change follows at the budget')
  assert.equal(on.rt.bounce.historyLost, false, 'the next image reads its history again')
  assert.equal(on.follow(0.5), 1, 'down to a third of the last image’s: not a big change')
  assert.equal(on.follow(0.1), 2, 'down to a fifth of it: a big change')
  assert.ok(Math.abs(on.rt.bounce.sunColour - 0.1) < 1e-6, 'the colour is kept')
  const off = run(false)
  assert.equal(off.follow(1), 0)
  assert.equal(off.rt.bounce.sunColour, 1, 'the colour is kept though nothing is discarded')
  assert.equal(off.follow(100), 0)
  assert.equal(off.rt.bounce.historyLost, false, 'nothing followed at once: the history is read')
})

/** A runtime of no sun whose sky light is set (`setSkyLightSource`) and followed an image at a time:
 *  per image, whether the rays restarted (`skyEpoch`) and the probes were discarded. */
function skyFollowed() {
  const rt = {
    bounce: { sunColour: 0, skyColour: 0, historyLost: false, skyEpoch: 0 },
    context: {},
    lights: { store: storeOf([]), lampsOn: true },
    // No device: before any first image, the sky shown (`skyShown`).
    gpu: {},
  }
  let discarded = 0
  const probes = { discard: () => discarded++ }
  const image = (source: SkyLightSource | undefined) => {
    const epoch = rt.bounce.skyEpoch,
      before = discarded
    setSkyLightSource(rt as never, source)
    followGlobalLighting(rt as never, probes)
    return { restarted: rt.bounce.skyEpoch !== epoch, discarded: discarded !== before }
  }
  return { rt, image }
}

/** A specified cubemap of no cube, `intensity` strong, given the backdrop's picture in its place where
 *  `backdrop` (its intensity) is given. */
function skySource(intensity: number, backdrop?: number): SkyLightSource {
  const part = resolveSkyLight(
    { color: [0.5, 1, 0.25], intensity, realTimeCapture: false, sourceType: 'specifiedCubemap' },
    DEFAULT_SKY_QUALITY,
  )
  if (backdrop === undefined) return { part, position: [0, 0, 0] }
  const shown = { view: {} as GPUTextureView, version: 1, turn: [0, 1] as const, scale: backdrop }
  return { part, position: [0, 0, 0], backdrop: shown }
}

test('a sky light is read by its colour: its greatest channel times its intensity', () => {
  const { rt, image } = skyFollowed()
  assert.deepEqual(image(skySource(1)), { restarted: true, discarded: true }, 'it appears')
  assert.equal(rt.bounce.skyColour, 1)
  assert.deepEqual(image(skySource(2)), { restarted: true, discarded: false })
  assert.equal(rt.bounce.skyColour, 2)
  assert.deepEqual(image(skySource(9)), { restarted: true, discarded: true })
  assert.equal(rt.bounce.skyColour, 9)
  assert.deepEqual(image(undefined), { restarted: true, discarded: true }, 'it goes')
  assert.equal(rt.bounce.skyColour, 0)
})

test('a backdrop’s intensity moves the indirect light as the sky light’s own does: a jump past four times discards the probes, a drag does not', () => {
  const light = skyFollowed(),
    backdrop = skyFollowed()
  const steps = [1, 1.5, 10, 9, 1]
  const lit = steps.map((intensity) => light.image(skySource(intensity, 1)))
  const pictured = steps.map((scale) => backdrop.image(skySource(1, scale)))
  assert.deepEqual(pictured, lit, 'the same restarts, image by image')
  assert.deepEqual(
    pictured.map((step) => step.discarded),
    [true, false, true, false, true],
    'it appears, a drag, a jump, a drag, a fall',
  )
  assert.ok(
    pictured.every((step) => step.restarted),
    'the rays restart at each move',
  )
  // A real-time capture draws the picture at its intensity in its faces: its colour carries none.
  const realTime = resolveSkyLight({ color: [0.5, 1, 0.25] }, DEFAULT_SKY_QUALITY)
  const shown = { view: {} as GPUTextureView, version: 1, turn: [0, 1] as const, scale: 10 }
  const captured = skyFollowed()
  captured.image({ part: realTime, position: [0, 0, 0], backdrop: shown })
  assert.deepEqual(
    captured.image({ part: realTime, position: [0, 0, 0], backdrop: { ...shown, scale: 1 } }),
    { restarted: false, discarded: false },
    'its capture follows it on its slices',
  )
  const other = { ...shown, view: {} as GPUTextureView }
  assert.equal(
    captured.image({ part: realTime, position: [0, 0, 0], backdrop: other }).restarted,
    false,
    'another picture restarts the rays once, as its cube lands (`encodeSkyCapture`), not as it is handed',
  )
  assert.equal(backdrop.rt.bounce.skyColour, light.rt.bounce.skyColour)
  assert.deepEqual(backdrop.image(skySource(1, 1)), { restarted: false, discarded: false }, 'still')
})
