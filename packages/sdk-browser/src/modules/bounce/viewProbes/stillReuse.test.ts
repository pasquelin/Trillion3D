// The probes that reuse the last image's light (`viewProbeAmortizedTracing`) over a still view, on the shipped trace's read and the
// shipped composite, its landing by the tile's noise included. Landed again at each image, two copies of a light fell in one texel and
// none in the next, a hole the filter filled from its neighbours: a uniform light of 1 read 1.6 and more, and grew with the period.
import test from 'node:test'
import assert from 'node:assert/strict'
import { stillProbes, SIDE } from './stillProbes.fixture.ts'

const mean = (texels: number[][], k = 0) =>
  texels.reduce((sum, texel) => sum + texel[k]!, 0) / texels.length
/** The four probes' weights a jittered placement reads, by image. */
const spread = (image: number) => {
  const f = (image * 0.618) % 1
  return [(1 - f) * 0.7, f * 0.7, (1 - f) * 0.3, f * 0.3]
}

test('a uniform light held over 200 images of a still view: the mean every probe traced gives, at a period of 4, 8 and 16', () => {
  const WARM = 40
  const held = (period: number, IMAGES = 200, weights = spread) => {
    let sum = 0,
      last = 0
    stillProbes(() => ({ light: 1, distance: 3 }), weights).run(period, IMAGES, (image, texels) => {
      if (image >= WARM) sum += mean(texels) / (IMAGES - WARM)
      if (image >= IMAGES - 16) last += mean(texels) / 16
    })
    return { sum, last }
  }
  const whole = held(1, 80)
  for (const period of [4, 8, 16])
    // The longest period also where each probe reads its own last record alone.
    for (const weights of period === 16 ? [spread, () => [1, 0, 0, 0]] : [spread]) {
      const { sum, last } = held(period, 200, weights)
      const of = `period ${period}: ${sum}, ${last} at the end, for ${whole.sum}`
      assert.ok(Math.abs(sum / whole.sum - 1) < 0.02, of)
      assert.ok(Math.abs(last / whole.sum - 1) < 0.04, of)
    }
})

test('the hit a reused texel names keeps its code image after image, and its occlusion', () => {
  const codes = new Set<number>()
  let first = 0
  stillProbes(() => ({ light: 1, distance: 0.5 })).run(16, 16, (image, texels, ao) => {
    texels.forEach((texel) => texel[3]! > 0 && codes.add(texel[3]!))
    const open = ao.filter((texel) => texel[0]! < 1)
    if (image === 0) first = mean(open)
    else
      assert.ok(Math.abs(mean(open) - first) < 0.15, `image ${image}: ${mean(open)} for ${first}`)
  })
  assert.deepEqual([...codes], [8], 'half a metre, the code 8, at every image')
})

test('a probe keeps its share of moving light between its turns', () => {
  // Eight rays of sixty-four meet what moves; at the period of 4, each probe is traced one image in four.
  const still = stillProbes((lane) => ({ light: 1, distance: 3, moving: lane < SIDE }))
  still.run(4, 12, (image) =>
    still.moving.forEach((share, p) =>
      assert.ok(Math.abs(share - 1 / 8) < 1 / 255, `image ${image}, probe ${p}: ${share}`),
    ),
  )
})
