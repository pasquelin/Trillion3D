// The light's short memory beside its history (`temporalWgsl.ts`, `spLightChanged`): a cut beside the fast update's for a change no
// mover explains. The luminance the integration left the pixel the image before and this image's, against the long history, over the
// noise of what the pixel reads (its four probes' spread, an eighth at least); the fast update stays the floor, and a still pixel's draws
// are written bit for bit as its law alone writes them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { temporalShader } from '../../modules/bounce/screen/temporalWgsl.ts'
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
/** What the last image wrote of the pixel: its light, its counts, its fast update, its hold and its short memory. */
type Kept = { light: number[]; frames: number; fast: number; hold: number; short: number[] }

/** An image of a still road pixel under the fresh light `light` read with the noise `noise` (its four probes' spread), a share `moving`
 *  of it moving (its probes' rays on a mover), the history `kept` the last image wrote. */
const imageOf = (light: Light, noise: number, kept: Kept, moving = 0.004) =>
  temporalPixel({
    ...ROAD,
    fresh: [...rgb(light), moving],
    noise,
    kept: {
      light: kept.light,
      occlusion: [0, 1, 0, 0.6],
      counts: [kept.frames, kept.fast, LONGEST],
      hold: kept.hold,
      short: kept.short,
    },
  })
const keptOf = (pixel: ReturnType<typeof imageOf>): Kept => ({
  light: pixel.light,
  frames: pixel.frames,
  fast: pixel.fastHeld,
  hold: pixel.hold,
  short: pixel.memory,
})
/** The road settled at `light`, read with the noise `noise`. */
const settled = (light: Light, noise = 0.05): Kept => ({
  light: rgb(light),
  frames: LONGEST,
  fast: 0,
  hold: 0,
  short: [luminanceOf(rgb(light)), Math.max(noise, 0.125)],
})
/** The images `lights` in turn from `kept`, each read with `noise` and `moving`: each one's pixel. */
const run = (kept: Kept, lights: Light[], noise = 0.05, moving = 0.004) =>
  lights.map((light) => {
    const pixel = imageOf(light, noise, kept, moving)
    kept = keptOf(pixel)
    return pixel
  })

test('a still pixel’s draws of probes that disagree keep the fast update’s law bit for bit: 64 images, and a still noise of a tenth', () => {
  // The four probes 0.2, 1, 0.6 and 0.9 at a quarter each: one drawn an image, a deviation of 0.46 of their mean, which the integration
  // leaves beside the light. The same images through a history that sees no change (a noise of ten): every word the same, the count whole.
  // Weighed against a running mean of its residuals, a draw that happened to agree lowered it and the next one was a change.
  const probes = [0.2, 1, 0.6, 0.9]
  const views = {
    'one probe of four drawn': {
      kept: settled(0.675, 0.46),
      lights: Array.from({ length: 64 }, (_, n) => probes[(n * 7 + 3) % 4]!),
      noise: 0.46,
    },
    'a still noise of a tenth': {
      kept: settled(1),
      lights: Array.from({ length: 64 }, (_, n) => 1 + 0.1 * Math.sin(2.4 * n)),
      noise: 0.02,
    },
  }
  for (const [view, { kept, lights, noise }] of Object.entries(views)) {
    let seen = kept,
      blind = kept
    for (const [image, light] of lights.entries()) {
      const a = imageOf(light, noise, seen)
      const b = imageOf(light, 10, { ...blind, short: [blind.short[0]!, 10] })
      assert.equal(a.frames, LONGEST, `${view}, image ${image}: the count whole`)
      assert.deepEqual(a.word, b.word, `${view}, image ${image}: the light bit for bit`)
      seen = keptOf(a)
      blind = keptOf(b)
    }
  }
})

test('the fast update is the floor: a pixel whose probes see a mover is cut to an image whether its light changed or not', () => {
  // Half its probes' rays on a mover: its count cut to one image, the light now at a half, as the reference's law cuts it. With the
  // detector alone, the darkness of a wheel's contact lay within the noise of one probe drawn and stayed behind the car.
  const [first] = run(settled(1), [0.6], 0.05, 0.5)
  assert.ok(first!.frames < 1, `one image: ${first!.frames}`)
  assert.ok(Math.abs(first!.light[0]! - 0.8) < 0.02, `a half of the light now: ${first!.light}`)
})

test('a light turned with nothing moving — a projector’s rosace leaving a wall — is followed in two images, in the colour it has now', () => {
  // The rosace's red (luminance 0.37) for the wall's own light (0.104): 72 % of the brighter, under six noises of an eighth for one image,
  // past four and a half for two that agree. With the fast update (no ray meets a moving surface) the red stayed, an eleventh an image.
  const wall = [0.1, 0.1, 0.15]
  const [first, second] = run(settled([1, 0.2, 0.2]), [wall, wall])
  assert.ok(first!.light[0]! > 0.85, `one image is no change yet: ${first!.light}`)
  for (const [channel, value] of wall.entries())
    assert.ok(
      Math.abs(second!.light[channel]! - value) < 0.01,
      `channel ${channel}: ${second!.light}`,
    )
  // And back: the rosace on again, a rise as large over the brighter light.
  const [, lit] = run(settled(wall), [
    [1, 0.2, 0.2],
    [1, 0.2, 0.2],
  ])
  assert.ok(
    Math.abs(lit!.light[0]! - 1) < 0.02 && Math.abs(lit!.light[1]! - 0.2) < 0.01,
    `${lit!.light}`,
  )
})

test('a change under the noise of what the pixel reads is the history’s to follow: a fifth of the light, two images, no cut', () => {
  const [, second] = run(settled(1), [0.8, 0.8])
  assert.equal(second!.frames, LONGEST, 'its ten images')
})

/** The law alone (it reads nothing but its arguments): the history's luminance `history`, the short memory kept `memory` (the last image's
 *  luminance and its noise), this image's `fresh` and `noise`, whether it was read and whether the history may give way. */
const { spLightChanged } = shaderRun<{
  spLightChanged: (
    history: number,
    memory: number[],
    fresh: number,
    noise: number,
    reading: boolean,
    follows: boolean,
  ) => { twice: number; scale: number; once: number; cut: number; memory: number[] }
}>(temporalShader(1, [4, 2], true, 1), ['spLightChanged'], {})
const changed = (
  history: number,
  memory: number[],
  fresh: number,
  noise = 0.05,
  reading = true,
  follows = true,
) => spLightChanged(history, memory, fresh, noise, reading, follows)
const near = (a: number, b: number, what: string, within = 1e-4) =>
  assert.ok(Math.abs(a - b) < within, `${what}: ${a}, not ${b}`)

test('the law: over the brighter light, two images the same side past three noises (all at 4.5), one past six (all at eight), an eighth at the least', () => {
  // An eighth: three noises are 0.375, four and a half 0.5625, six 0.75, eight 1.
  near(changed(1, [0.55, 0.125], 0.55).twice, 0.4, 'both 0.45 under: 3.6 noises, two fifths')
  near(changed(1, [0.55, 0.125], 0.55).cut, 0.4, 'and as much of its images')
  assert.equal(changed(1, [0.4, 0.125], 0.4).twice, 1, 'both 0.6 under: all of it')
  assert.equal(changed(1, [1.6, 0.125], 0.4).twice, 0, 'either side: no change two images hold')
  near(changed(1, [1, 0.125], 0.125).once, 0.5, 'one image 0.875 under: seven noises, half')
  near(
    changed(0.125, [0.125, 0.125], 1).once,
    0.5,
    'a rise as large over the brighter light, alike',
  )
  assert.equal(changed(1, [1, 0.125], 0.3).once, 0, 'one image 0.7 under: under six noises, none')
  // The noise of what the pixel reads, this image's or the last one's, the larger: draws that disagree make it wide.
  assert.equal(changed(1, [0.4, 0.125], 0.4, 0.3).twice, 0, 'a spread of 0.3: 0.6 is two noises')
  assert.equal(changed(1, [0.4, 0.3], 0.4, 0.05).twice, 0, 'the last image’s spread alike')
  near(
    changed(1, [0.6, 0.125], 0.7).scale,
    0.6 / 0.7,
    'this image’s light at the last image’s luminance',
    1e-6,
  )
})

test('the short memory: this image’s luminance and its noise, an eighth at least; kept where nothing was read; none taken to black', () => {
  assert.deepEqual(changed(1, [1, 0.125], 0.9, 0.3).memory, [0.9, 0.3])
  assert.deepEqual(changed(1, [1, 0.125], 0.9, 0.01).memory, [0.9, 0.125], 'an eighth at least')
  const unread = changed(1, [0.4, 0.2], 0.1, 0.05, false)
  assert.deepEqual(
    [unread.cut, unread.memory],
    [0, [0.4, 0.2]],
    'a pixel that read nothing keeps its memory',
  )
  const held = changed(1, [0.4, 0.125], 0.4, 0.05, true, false)
  assert.deepEqual(
    [held.cut, held.twice, held.once],
    [0, 0, 0],
    'no fast update allowed: nothing taken nor cut',
  )
  assert.equal(
    changed(1, [0, 0], 0.4).twice,
    0,
    'no memory (a history the young filter gave): no image before to agree with',
  )
  const first = temporalPixel({ ...ROAD, fresh: [0.5, 0.5, 0.5, 0.5], noise: 0.2 })
  assert.ok(
    Math.abs(first.memory[0]! - 0.5) < 1e-3 && Math.abs(first.memory[1]! - 0.2) < 1e-3,
    `${first.memory}`,
  )
  assert.deepEqual(
    temporalPixel({ ...ROAD, fresh: [0, 0, 0, 0] }).memory,
    [0, 0],
    'no reading, no history: none',
  )
})
