// A view whose probes are traced a share an image (`viewProbeAmortizedTracing`), image after image on the kit's device: the tiles take
// their turns by the view's own count of images, not by its noise's clock — which a page freezes, and which begins again with the light:
// read there, some tiles were never traced again, and kept the light of before —; its history is dropped where the texture its next image
// reads is not the one the last wrote; and, still, it stops being drawn once its last tiles have taken a change in. (#1663)
import test from 'node:test'
import assert from 'node:assert/strict'
import { probesRuntime } from '../../../lighting/deferred/viewProbesRuntime.fixture.ts'
import { imagesToForget } from '../../../lighting/bounce/screen/historyReady.ts'
import { viewProbesSettling } from './frame.ts'
import type { ViewProbeImage } from './modeFlags.ts'

/** What an image told its kernels, and whether the last one's light was kept for it. */
type Told = Pick<ViewProbeImage, 'frame' | 'cast' | 'sequence' | 'history'>

/** A view of the probes under `options`, its history begun; `next` draws an image and gives what its kernels were told. */
async function amortized(options: Record<string, unknown> = {}) {
  const context = { viewProbeAmortizedTracing: true, ...options }
  const { rt, encode } = await probesRuntime(context)
  await encode()
  const view = rt.gpu.viewProbes!
  const write = view.write
  let told: Told
  view.write = (geometry, settings, image) => {
    const { frame, cast, sequence } = image
    told = { frame, cast, sequence, history: view.history }
    write(geometry, settings, image)
  }
  const next = async () => (await encode(), told)
  return { rt, context: rt.context as unknown as Record<string, unknown>, view, next }
}

test('the tiles take their turns by the view’s own count, the noise’s clock frozen or begun again', async () => {
  for (const frozen of [false, true]) {
    const { rt, next } = await amortized({ freezeTemporalSequences: frozen })
    const { cast: first } = await next()
    for (let image = 1; image < 6; image++) {
      // The light begins again: the noise's clock with it.
      if (image === 3) rt.run.images = 0
      const { frame, cast, sequence } = await next()
      assert.equal(frame, 0, 'the clock stands still')
      assert.equal(cast, first + image, 'each image one more')
      assert.equal(sequence, frozen ? 0 : cast, 'frozen, no ray turns')
    }
  }
})

test('from no filter pass to an even count and back, the history whose light no image kept is dropped once', async () => {
  const { context, next } = await amortized({ viewProbeSpatialFilterPasses: 2 })
  const drop = async (passes: number) => {
    Object.assign(context, { viewProbeSpatialFilterPasses: passes })
    return [(await next()).history, (await next()).history]
  }
  assert.equal((await next()).history, true)
  assert.deepEqual(await drop(0), [false, true])
  assert.deepEqual(await drop(2), [false, true])
  assert.deepEqual(await drop(4), [true, true], 'between two even counts, the same texture')
})

test('a still view is drawn till its last tiles have taken the change in, then rests, the clock frozen too', async () => {
  for (const [period, frozen] of [
    [4, false],
    [4, true],
    [10, false],
  ] as const) {
    const { rt, next } = await amortized({
      viewProbeAmortizedTracingPeriod: period,
      freezeTemporalSequences: frozen,
    })
    rt.run.viewImages = 0
    Object.assign(rt.run.gate, { hold: { noise: { changedAt: 0 } } })
    let drawn = 0
    while (viewProbesSettling(rt) && drawn < 400) {
      await next()
      rt.run.viewImages++
      drawn++
    }
    assert.equal(drawn, imagesToForget(10) + period - 1, `period ${period}, frozen ${frozen}`)
  }
})
