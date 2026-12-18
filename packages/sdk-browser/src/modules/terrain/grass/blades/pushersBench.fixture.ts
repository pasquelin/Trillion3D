// What the push field's tests share (`pushers.test.ts`, `pushersBox.test.ts`): a field on the
// tests' device and its pass run by the shader's twin.
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ensurePushField, stepPushField, type PushField } from './pushers.ts'
import { pushRead, pushTexels, pushUpdate } from './pushField.fixture.ts'
import { PUSH_FIELD_VIEW, PUSH_LIFE_SECONDS, PUSH_UPDATE } from './pushWgsl.ts'

/** A field on the tests' device, and its two textures' texels as the twin draws them, each texel
 *  stored as `store` says (the device's half floats; as computed by default), the view's blades
 *  standing again `wake` seconds after a step. */
export function bench(wake = PUSH_LIFE_SECONDS, store?: (x: number) => number) {
  const fake = fakeDevice()
  const field = ensurePushField(fake.device as unknown as GPUDevice, { viewKey: {} })
  const texels = [pushTexels(), pushTexels()] as const
  // The world's time and the view's counted image, one more each frame; a first image stepped.
  const clock = { time: 0, image: 0 }
  stepPushField(field, [0, 0, 0], clock, new Float32Array(6), 0, true)
  let passes = 0
  /** The view's wake from the next frame on: a variety's trample changed in the editor. */
  const setWake = (seconds: number) => (wake = seconds)
  /** One frame: the eye at `(x, z)`, `seconds` after the last, `pushers` as `[x, y, z, r, vx, vz]`. */
  const frame = (x: number, z: number, seconds: number, pushers: number[][] = [], ready = true) => {
    const list = new Float32Array(Math.max(pushers.length, 1) * 6)
    pushers.forEach((p, k) => list.set(p, k * 6))
    clock.time += seconds
    clock.image++
    const drawn = stepPushField(field, [x, 0, z], clock, list, pushers.length, ready, wake)
    assert.equal(drawn, field.drawn)
    if (drawn) {
      passes++
      runPass(field, texels)
      if (store) {
        const t = texels[field.now]
        for (let k = 0; k < t.length; k++) t[k] = store(t[k]!)
      }
    }
    return drawn
  }
  /** The push read at `(x, z)`, now and as the frame before drew it, as `pushAt` and `pushPrevAt`
   *  read it: none where the block says the field is all upright. */
  const live = PUSH_FIELD_VIEW.at.live
  const at = (x: number, z: number) =>
    field.view.words.i[live] === 0
      ? [0, 0]
      : pushRead(texels[field.now], [field.origin[0], field.origin[1]], x, z)
  const before = (x: number, z: number) =>
    field.view.words.i[live + 1] === 0
      ? [0, 0]
      : pushRead(texels[field.then], [field.before[0], field.before[1]], x, z)
  return { field, frame, at, before, passes: () => passes, fake, clock, setWake }
}

/** The pass, as the device runs it on the words `stepPushField` wrote. */
function runPass(field: PushField, texels: readonly [Float64Array, Float64Array]) {
  const { f, i: n } = field.update.words,
    { at } = PUSH_UPDATE
  const pushers: number[][] = []
  for (let k = 0; k < n[at.count]; k++) {
    const w = at.pushers + 8 * k
    pushers.push([f[w], f[w + 1], f[w + 2], f[w + 4], f[w + 5]])
  }
  pushUpdate(
    texels[field.then],
    texels[field.now],
    [n[at.origins], n[at.origins + 1]],
    [n[at.origins + 2], n[at.origins + 3]],
    f[at.fall],
    f[at.seconds],
    pushers,
    n[at.carry] !== 0,
  )
}
