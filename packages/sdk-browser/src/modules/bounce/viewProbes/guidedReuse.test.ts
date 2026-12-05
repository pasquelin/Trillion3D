// The guided rays leave some texels of a probe with no ray at an image: their light, zero, is part of the estimate the weights of the
// others make unbiased. The spatial filter takes a texel whose code says no ray fell in it as a hole its neighbours fill
// (`spGatherNeighbour`): a guided probe's empty texel is not a hole, so its lane's word says it is asked (`SP_RAY_ASKED`) and the
// composite counts it as gathered, at zero. Counted as holes, the texels that took a ray stood for the whole probe at their weights: the
// light grew by one over the share of texels a ray fell in, and, the probes that reuse the last image's light (`viewProbeAmortizedTracing`)
// reading it back, grew again at each image. A reused probe copies the last image's light, each lane its own texel, whole
// (`SP_HIT_REUSED`): drawn again through the guided weights it stayed unbiased, but its error multiplied from image to image and the light
// of a still view sank. Over a still view the two together must hold the light the probes hold with both off.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LIGHT, PDF, RAYS, asked, guidedProbe } from './guidedRays.fixture.ts'

const probe = guidedProbe(PDF, 1e6)

test('every texel a guided probe asks counts as gathered at every image, at zero where no ray fell: the filter reads no hole', () => {
  for (let d = 0; d < 256; d++) {
    const { landed } = probe.image(32, (d + 0.5) / 256, (t) => LIGHT[t]!)
    for (let t = 0; t < RAYS; t++) assert.equal(landed[t], asked(PDF, t), `image ${d}, texel ${t}`)
  }
})

/** The spatial filter of a texel over five probes (`spFilterTexel`): the mean of those whose texel counts as gathered, none where no one does. */
const filtered = (values: readonly number[], landed: readonly boolean[]) => {
  const kept = values.filter((_, k) => landed[k])
  return kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : 0
}

test('reused and guided together hold, over a still view, the light the probes hold with both off', () => {
  // Five probes on one surface under the same light, each the others' neighbour; a probe is traced once in four images (its turn), and
  // between its turns reads the last image's filtered light (`spReusedRay`) through its guided rays, weighed as traced ones.
  const PROBES = 5,
    IMAGES = 600,
    count = 32
  let history = LIGHT.slice()
  let gathered = LIGHT.map((_, t) => asked(PDF, t))
  const sum = new Array<number>(RAYS).fill(0)
  for (let i = 0; i < IMAGES; i++) {
    const images = Array.from({ length: PROBES }, (_, p) => {
      const xi = (0.5 + 0.6180339887 * (i * PROBES + p)) % 1
      const seen = history
      if ((i + p) % 4 === 0) return probe.image(count, xi, (t) => LIGHT[t]!)
      return probe.image(count, xi, (t) => seen[t]!, gathered)
    })
    history = Array.from({ length: RAYS }, (_, t) =>
      filtered(
        images.map((m) => m.value[t]!),
        images.map((m) => m.landed[t]!),
      ),
    )
    gathered = Array.from({ length: RAYS }, (_, t) => images.some((m) => m.landed[t]))
    if (i >= 100) history.forEach((v, t) => (sum[t]! += v))
  }
  let total = 0,
    off = 0
  for (let t = 0; t < RAYS; t++) {
    if (!asked(PDF, t)) continue
    total += sum[t]! / (IMAGES - 100)
    off += LIGHT[t]!
  }
  assert.ok(Math.abs(total / off - 1) <= 0.03, `the light ${total} for ${off} with both off`)
})
