// A cube of the sky light made whole with a light the bounce has not read begins the bounce's
// light again once (`skyEpoch`), in the image that shows it, every view drawn with it: the capture
// tells it (`landed`) for each source — a real-time cube owed, a cubemap's or a picture's of
// another key, a picture written again once its owed cubes are made, a captured scene — and the
// frame's one hearer moves the epoch (`captureOf`). The image's step begins nothing of its own;
// a picture tells once a write, once a film as it stops, once as it is taken back, nothing at rest.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { airShapeKey } from '../../lighting/atmosphere/shape.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { SkyLightBackdrop } from '../../modules/sky/kit.fixture.ts'
import { airShapeOfRuntime } from './airState.ts'
import { encodeSkyCapture } from '../../modules/sky/kit.fixture.ts'
import { readyLight } from './skyFollow.fixture.ts'
import { turns, stepUntil } from '../../../../../tests/kit/turns.ts'

/** The light of `readyLight`, captured in real time or taken from a specified cubemap, the frame's
 *  gate recording what it is asked: the causes of the views drawn again, `drawn`. */
function frameLight(realTime: boolean) {
  const { rt, state } = readyLight()
  const { device } = fakeDevice({ limits: { maxTextureDimension2D: 8192 } })
  const drawn: number[] = [],
    failures: unknown[] = []
  const asked = (cause: number) => void drawn.push(cause)
  Object.assign(rt.gpu, { device })
  Object.assign(rt.run, { gate: { breakView: asked, resourcesChanged: asked } })
  const diagnosticFailure = (_: string, error: unknown) => void failures.push(error)
  Object.assign(rt, { diag: { diagnosticFailure } })
  const { part } = state.source!
  if (!realTime) {
    const light = { ...part.light, realTimeCapture: false, sourceType: 'specifiedCubemap' as const }
    state.source = { ...state.source!, part: { ...part, light } }
  }
  return { rt, state, device, drawn, failures }
}

test('the image’s step begins no light of its own: a capture whose owed falls, real-time or cubemap, tells its own cube', () => {
  for (const realTime of [true, false]) {
    const { rt, state, device, drawn } = frameLight(realTime)
    const reads = [true, false]
    const read = state.capture!.read()
    state.capture = {
      ready: true,
      get owed() {
        return reads.shift() ?? false
      },
      encode() {},
      read: () => read,
      prepareBackdrop() {},
    } as never
    state.shape = airShapeKey(airShapeOfRuntime(rt))
    // The light handed to the frame (`readyLight`, `setSkyLightSource`) began it once already: a
    // light that came. The step's own beginnings are counted.
    const before = rt.bounce.skyEpoch
    encodeSkyCapture(rt, device, {} as GPUCommandEncoder)
    assert.equal(rt.bounce.skyEpoch - before, 0, realTime ? 'real time' : 'cubemap')
    assert.deepEqual(drawn, [], 'no view drawn again by the step')
  }
})

test('a backdrop picture written again begins the bounce’s light once, as its owed cubes are whole — once more for a second write, once for a film, once as it is taken back; at rest, nothing', async () => {
  const { rt, state, device, drawn, failures } = frameLight(false)
  const view = device
    .createTexture({
      size: { width: 8, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  // The capture made by the frame, its hearer the frame's own.
  state.capture = state.shape = undefined
  // The pictures handed as the frame hands them (`followSkyBackdrop`): one object while it shows
  // the same, a write another of the same view and the same turn — one array while its rotation
  // holds (`turnOf`). The cube's key holds the turn as it is (`cubemapKey`): a turn made anew at
  // each image is another turn at each image, its cube made anew, the bounce begun again at each.
  const turn = [0, 1] as const
  const pictures = new Map<number, SkyLightBackdrop>()
  const shown = (version: number) => {
    let picture = pictures.get(version)
    if (!picture) pictures.set(version, (picture = { view, version, turn, scale: 1 }))
    return picture
  }
  const frame = async (backdrop?: SkyLightBackdrop) => {
    state.source = { ...state.source!, backdrop }
    encodeSkyCapture(rt, device, device.createCommandEncoder())
    await turns(1)
  }
  /** Forty images at rest on the picture of `version`, or on none, each handed a copy of it — the
   *  cube reads its fields, never the object —: the bounce's light begun again at none. */
  const rest = async (version?: number) => {
    const at = rt.bounce.skyEpoch
    for (let n = 0; n < 40; n++) await frame(version ? { ...shown(version) } : undefined)
    assert.equal(rt.bounce.skyEpoch, at, `at rest on ${version ?? 'no picture'}: no beginning`)
  }
  /** The picture written at `versions`, one an image, then images until the cubes owed are made. */
  const write = async (...versions: number[]) => {
    for (const version of versions) await frame(shown(version))
    const last = shown(versions[versions.length - 1])
    await stepUntil(() => !state.capture!.owed, 100, frame, last)
    assert.equal(state.capture!.owed, false, `the cubes ${versions.join(', ')} owed are whole`)
  }
  const start = rt.bounce.skyEpoch
  await stepUntil(
    () => rt.bounce.skyEpoch !== start,
    40,
    () => frame(shown(1)),
  )
  assert.equal(rt.bounce.skyEpoch - start, 1, 'the picture’s cube landed: one beginning')
  const landed = rt.bounce.skyEpoch
  const begun = () => rt.bounce.skyEpoch - landed
  await rest(1)
  assert.deepEqual(drawn, [CAUSE.skyCubeLanded], 'nor any view drawn again')
  await write(2)
  assert.equal(begun(), 1, 'the write shown: begun again, exactly once')
  assert.deepEqual(drawn, [CAUSE.skyCubeLanded, CAUSE.skyCubeLanded], 'every view drawn with it')
  await rest(2)
  await write(3)
  assert.equal(begun(), 2, 'written twice: begun twice')
  // A film: a write at each image owes its cubes again at each (sliced), whole once it stops.
  await write(4, 5, 6)
  assert.equal(begun(), 3, 'written on three images in a row: once, its last write whole')
  await rest(6)
  await frame()
  assert.equal(begun(), 4, 'taken back: the light it gave is gone, once')
  await rest()
  assert.deepEqual(drawn, Array(5).fill(CAUSE.skyCubeLanded), 'every view drawn once a beginning')
  assert.deepEqual(failures, [])
})
