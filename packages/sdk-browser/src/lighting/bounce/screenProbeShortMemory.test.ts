// The light's short memory beside its history (`temporalWgsl.ts`, `spLightChanged`): the luminance the integration left the pixel the
// image before and this image, against the long history, over the noise the pixel's light shows. A change two images agree on past three
// noises takes the history to the light now, one this image alone shows past six takes this image's light, and the count is cut as far;
// a still view's noise is written bit for bit as before, whatever moves near it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { temporalShader } from './screen/temporalWgsl.ts'
import { LONGEST, luminanceOf, temporalPixel } from './temporalPixel.fixture.ts'

/** The occlusion of the road, settled and still: none of these tests moves it. */
const ROAD = {
  occlusion: [0, 1, 0, 0.6],
  hood: [
    [0, 1, 0, 0.6],
    [0.05, 0.05, 0.05, 0.05],
  ],
}

type Light = number | number[]
const rgb = (light: Light) => (typeof light === 'number' ? [light, light, light] : light)
/** What the last image wrote of the pixel: its light, its counts, its fast update and its short memory. */
type Kept = { light: number[]; frames: number; fast: number; short: number[] }

/** An image of a still road pixel under the fresh light `light`, a share `moving` of it moving (its probes' rays on a mover), the history
 *  `kept` the last image wrote. */
const imageOf = (light: Light, kept: Kept, moving = 0.004) =>
  temporalPixel({
    ...ROAD,
    fresh: [...rgb(light), moving],
    kept: { light: kept.light, occlusion: [0, 1, 0, 0.6], counts: [kept.frames, kept.fast, LONGEST], short: kept.short },
  })
const keptOf = (pixel: ReturnType<typeof imageOf>): Kept => ({
  light: pixel.light,
  frames: pixel.frames,
  fast: pixel.fastHeld,
  short: pixel.memory,
})
/** The road settled at `light`, its noise a twentieth of it. */
const settled = (light: Light, noise = 0.05): Kept => ({
  light: rgb(light),
  frames: LONGEST,
  fast: 0,
  short: [luminanceOf(rgb(light)), noise],
})
/** The images `lights` in turn from `kept`: each one's pixel. */
const run = (kept: Kept, lights: Light[], moving = 0.004) =>
  lights.map((light) => {
    const pixel = imageOf(light, kept, moving)
    kept = keptOf(pixel)
    return pixel
  })

test('a still pixel whose light drops by half as a mover’s shadow arrives follows it within two images, its probes’ rays on the mover or not', () => {
  // Ten noises at once: this image's light taken whole. With the fast update a still road no ray of which met the mover kept an eleventh
  // (0.955, then 0.913); one whose rays met it held a half of the light before (0.75, then 0.625): the wheels' earlier places.
  for (const moving of [0.004, 0.5]) {
    const [first, second] = run(settled(1), [0.5, 0.5], moving)
    assert.ok(first!.light[0]! < 0.52, `moving ${moving}: at the image it comes (${first!.light})`)
    assert.ok(Math.abs(second!.light[0]! - 0.5) < 0.02, `moving ${moving}: followed (${second!.light})`)
    assert.ok(first!.frames < 1, `the count cut to the least: ${first!.frames}`)
    assert.ok(second!.frames > first!.frames, `then regrowing: ${second!.frames}`)
  }
})

test('a light turned with nothing moving — a projector’s rosace gone from a wall — is followed in two images, in the colour it has now', () => {
  // Red light of luminance 0.37 for blue of 0.258: six noises, not one image's ten. The two images agree: the history is taken to the blue
  // now. Its luminance alone taken, the red stayed a veil while the count regrew; with the fast update (no ray meets a moving surface)
  // the red stayed, an eleventh an image.
  const blue = [0.2, 0.2, 1]
  const [first, second] = run(settled([1, 0.2, 0.2]), [blue, blue])
  assert.ok(first!.light[0]! > 0.8, `one image is no change yet: ${first!.light}`)
  for (const [channel, value] of blue.entries())
    assert.ok(Math.abs(second!.light[channel]! - value) < 0.02, `channel ${channel}: ${second!.light}`)
})

test('two neighbours whose light changed alike hold counts within an image of each other, whatever share of their rays meets the mover', () => {
  // The road along a car's shadow: half the light gone at one pixel, 49 % at the next; the car in a third of the first's rays, 3 % of the
  // next one's. The fast update cut the first to one image and the next to 8.75: the outline of the rays' reach printed in the counts.
  const one = run(settled(1), [0.5, 0.5], 0.3)
  const next = run(settled(1), [0.51, 0.51], 0.03)
  for (const image of [0, 1])
    assert.ok(Math.abs(one[image]!.frames - next[image]!.frames) <= 1, `image ${image}: ${one[image]!.frames}, ${next[image]!.frames}`)
  // Where the light did not change, neither count is cut, the rays on the mover or not.
  for (const moving of [0.5, 0.004])
    assert.equal(run(settled(1), [1], moving)[0]!.frames, LONGEST, `moving ${moving}: its ten images`)
})

test('a still view’s noise keeps the long count and the light bit for bit: 64 images within its noise, and the draws of probes that disagree', () => {
  // The same images through a history that sees no change of its light (its noise all of it): every word the same.
  const quiet = (light: Light, kept: Kept) => imageOf(light, { ...kept, short: [kept.short[0]!, 1] })
  const views = {
    'a noise of a tenth': { kept: settled(1), lights: Array.from({ length: 64 }, (_, n) => 1 + 0.1 * Math.sin(2.4 * n)) },
    'the draws of a dark and a lit probe': { kept: settled(1, 0.3), lights: Array.from({ length: 64 }, (_, n) => (n % 3 ? 0.7 : 1.3)) },
  }
  for (const [view, { kept, lights }] of Object.entries(views)) {
    let noisy = kept,
      still = kept
    for (const [image, light] of lights.entries()) {
      const a = imageOf(light, noisy)
      const b = quiet(light, still)
      assert.equal(a.frames, LONGEST, `${view}, image ${image}: the count whole`)
      assert.deepEqual(a.word, b.word, `${view}, image ${image}: the light bit for bit`)
      noisy = keptOf(a)
      still = keptOf(b)
    }
  }
})

/** The law alone (it reads nothing but its arguments): the history's luminance `history`, the short memory kept `memory` (the last image's
 *  luminance and the noise), this image's `fresh`, whether it was read and whether the history may give way. */
const { spLightChanged } = shaderRun<{
  spLightChanged: (
    history: number,
    memory: number[],
    fresh: number,
    reading: boolean,
    follows: boolean,
  ) => { twice: number; scale: number; once: number; cut: number; memory: number[] }
}>(temporalShader(1, [4, 2], true, 1), ['spLightChanged'], {})
const changed = (history: number, memory: number[], fresh: number, reading = true, follows = true) =>
  spLightChanged(history, memory, fresh, reading, follows)

const near = (a: number, b: number, what: string, within = 1e-4) =>
  assert.ok(Math.abs(a - b) < within, `${what}: ${a}, not ${b}`)

test('the law: two images the same side past three noises, one past six, ramps of one and a half and of four noises', () => {
  const both = changed(1, [0.79, 0.05], 0.79)
  near(both.twice, 0.8, 'both 4.2 noises under: four fifths')
  near(both.cut, 0.8, 'and as much of its images')
  assert.equal(changed(1, [0.7, 0.05], 0.7).twice, 1, 'both six noises under: all of it')
  assert.equal(changed(1, [1.2, 0.05], 0.8).twice, 0, 'four noises either side: no change two images hold')
  assert.equal(changed(1, [1, 0.05], 0.8).cut, 0, 'four noises one image alone: none')
  near(changed(1, [1, 0.05], 0.6).once, 0.5, 'eight noises one image alone: half')
  near(changed(1, [0.6, 0.05], 0.7).scale, 0.6 / 0.7, 'this image’s light at the last image’s luminance', 1e-6)
  const held = changed(1, [0.5, 0.05], 0.5, true, false)
  assert.deepEqual([held.cut, held.twice, held.once], [0, 0, 0], 'no fast update allowed: nothing taken nor cut')
  assert.equal(held.memory[0], 0.5, 'its memory written all the same')
})

test('the noise: an eighth of each residual, held to twice itself; an eighth where none is kept, which no image before agrees with', () => {
  near(changed(1, [1, 0.05], 1.02).memory[1]!, 0.05 + (0.02 - 0.05) / 8, 'within it: toward the residual', 1e-6)
  near(changed(1, [1, 0.05], 1.25).memory[1]!, 0.05 + (0.1 - 0.05) / 8, 'a change it does not follow: an eighth of twice itself', 1e-6)
  near(changed(1, [1, 0.05], 0.4).memory[1]!, (0.05 * 7) / 8, 'one it follows: the residual none', 1e-6)
  assert.equal(changed(1, [1, 0.05], 1.25).memory[0], 1.25, 'the memory is this image’s luminance')
  // A history the young history's filter gave a pixel that held nothing has no memory: a half is four noises of a new one, under six.
  assert.equal(changed(1, [0, 0], 0.5).cut, 0, 'no memory: never taken to black')
  const unread = changed(1, [0.7, 0.05], 0.2, false)
  assert.deepEqual([unread.cut, unread.memory], [0, [0.7, 0.05]], 'a pixel that read nothing keeps its memory')
})

test('the short memory written: this image’s luminance and the noise, a new history’s an eighth, none where the pixel holds nothing', () => {
  const first = temporalPixel({ ...ROAD, fresh: [0.5, 0.5, 0.5, 0.5] })
  assert.ok(Math.abs(first.memory[0]! - 0.5) < 1e-3 && first.memory[1] === 0.125, `${first.memory}`)
  const nothing = temporalPixel({ ...ROAD, fresh: [0, 0, 0, 0] })
  assert.deepEqual(nothing.memory, [0, 0], 'no reading, no history: none')
})
