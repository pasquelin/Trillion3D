// The probes that reuse the last image's light (`viewProbeAmortizedTracing`) over a still view, on the shipped trace's read and the
// shipped composite, its landing by the tile's noise included. Landed again at each image, two copies of a light fell in one texel and
// none in the next, a hole the filter filled from its neighbours: a uniform light of 1 read 1.6 and more, and grew with the period.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../../math/src/scalar/quantile.ts'
import { SIDE, spread, stillProbes } from './stillProbes.fixture.ts'

/** The mean first channel of `texels`: a light, or an occlusion. */
const meanOf = (texels: number[][]) => mean(texels.map((texel) => texel[0]!))

test('a uniform light held over 200 images of a still view: the mean every probe traced gives, at a period of 4, 8 and 16', () => {
  const WARM = 40
  const held = (period: number, weights = spread) => {
    const light: number[] = []
    const still = stillProbes(() => ({ light: 1, distance: 3 }), weights)
    still.run(period, 200, (_, texels) => void light.push(meanOf(texels)), 4)
    return { sum: mean(light.slice(WARM / 4)), last: mean(light.slice(-8)) }
  }
  const whole = held(1)
  for (const period of [4, 8, 16])
    // The longest period also where each probe reads its own last record alone.
    for (const weights of period === 16 ? [spread, () => [1, 0, 0, 0]] : [spread]) {
      const { sum, last } = held(period, weights)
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
    if (image === 0) assert.ok(Math.abs((first = meanOf(open)) - 0.5) < 1 / 200, `${first}`)
    else
      assert.ok(
        Math.abs(meanOf(open) - first) < 1 / 200,
        `image ${image}: ${meanOf(open)} for ${first}`,
      )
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

test('a small near lamp before a dim far wall gives the light of every probe’s own rays, reused, through the filter’s three passes', () => {
  const LAMP = 3 * SIDE + 3
  const bright = (t: number) => ({
    light: t === LAMP ? 20 : 0.1,
    distance: t === LAMP ? 1.2 : 6,
  })
  const seen = (period: number) => {
    const images: number[] = []
    stillProbes(bright, spread, { passes: 3 }).run(
      period,
      60,
      (image, texels) => void (image >= 12 && images.push(meanOf(texels))),
      3,
    )
    return mean(images)
  }
  const [light, off] = [seen(10), seen(1)]
  assert.ok(Math.abs(light / off - 1) < 0.08, `${light} for ${off}`)
})

test('a ray a mesh answered is landed, and says nothing moves: only a reused ray is copied', () => {
  const played = (mesh: boolean) => {
    const still = stillProbes((t) => ({ light: 0.25 + ((t * 37) % 11) / 4, distance: 3, mesh }))
    const images: number[] = []
    still.run(4, 12, (_, texels) => void images.push(meanOf(texels)))
    return { images, moving: [...still.moving] }
  }
  assert.deepEqual(played(true), played(false))
})
