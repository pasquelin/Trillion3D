// Where the thin water's bent ray aims at a place an object standing out of the water hides (`waterBeside`): the bed is read beside
// the object, at the height aimed at, on the side nearest that place (#1744). Read back along the ray alone, one stretch of the bed was
// drawn over and over down the pole, a pale doubled trace beside it. The volume is the shipped one (`waterRefraction.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { seen } from './waterRefraction.fixture.ts'
import type { Shot } from './waterShot.fixture.ts'

const VIEW = [1280, 720] as const
/** A leaning pole, twelve pixels of the display wide, and a rock, each out of the water, seen from low over it at half the scale. */
const LOW = { depth: 0.4, pitch: 8.8, eye: 0.82, display: VIEW, scale: 0.5 }
const POLE: Shot = { ...LOW, pole: { x: -0.17, z: -3.3, lean: -0.255, half: 0.026, top: 1 } }
const ROCK: Shot = { ...LOW, pole: { x: 0, z: -3.3, lean: 0, half: 0.4, top: 0.15, deep: 0.2 } }

/** The most the bed behind the rock is read from the place aimed at, in pixels, on the mean: 33 along the ray alone. */
const ROCK_ALONG = 30

/** What each pixel of the row `y` of the image as drawn shows, from the column `from` to `to`. */
const row = (shot: Shot, y: number, from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => {
    const got = seen({ ...shot, at: [(from + i + 0.5) / 640, (y + 0.5) / 360] })
    return { ...got, off: Math.hypot(got.got[0]! - got.want[0]!, got.got[1]! - got.want[1]!) }
  })
type Seen = ReturnType<typeof row>[number]
/** The pixels that show the bed, the place they aim at hidden. */
const veiled = (pixels: readonly Seen[]) => pixels.filter((p) => p.veiled && !p.covered && !p.meets)

for (const [how, pyramid] of [
  ['the depth pyramid', undefined],
  ['no pyramid', 'none'],
] as const)
  test(`behind a leaning pole the bed is read beside it, no farther than its width, with ${how}`, () => {
    let count = 0
    for (let y = 180; y < 214; y += 3)
      for (const { off, reads, pole } of veiled(row({ ...POLE, pyramid }, y, 270, 310))) {
        count++
        assert.ok(off <= 7, `row ${y}: read ${off} pixels from the place aimed at`)
        assert.ok(pole < 0.5, `row ${y}: shows ${pole} of the pole`)
        assert.ok(reads < 22, `${reads} reads`)
      }
    assert.ok(count > 40, `the pole hides the place ${count} pixels aim at`)
  })

test('how far beside the pole the bed is looked for does not follow the stride of the way', () => {
  const thick = { ...POLE.pole!, half: 0.05 }
  for (const [thinWaterRefractionReads, thinWaterRefractionStride] of [
    [24, 3],
    [12, 6],
  ]) {
    const settings = { thinWaterRefractionReads, thinWaterRefractionStride }
    let count = 0
    for (let y = 182; y < 210; y += 4)
      for (const { off } of veiled(row({ ...POLE, pole: thick, settings }, y, 262, 318))) {
        count++
        assert.ok(
          off <= 14,
          `stride ${thinWaterRefractionStride}, row ${y}: read ${off} pixels away`,
        )
      }
    assert.ok(count > 40, `the pole hides the place ${count} pixels aim at`)
  }
})

test('the bed goes on without a seam on both sides of the pole: one step a row, from one side of it to the other', () => {
  for (let y = 180; y < 214; y += 3) {
    const pixels = row(POLE, y, 270, 310).filter((p) => !p.covered)
    let steps = 0
    pixels.slice(1).forEach((p, i) => {
      const before = pixels[i]!
      if (before.meets || p.meets || !(before.veiled || p.veiled)) return
      const step = Math.hypot(p.got[0]! - before.got[0]!, p.got[1]! - before.got[1]!)
      assert.ok(step <= 14, `row ${y}: a step of ${step} pixels`)
      if (step > 5) steps++
    })
    assert.ok(steps < 2, `row ${y}: ${steps} steps`)
  }
})

test('behind a wide rock the bed is read no farther than along the ray alone, by no more reads', () => {
  const pixels = Array.from({ length: 13 }, (_, i) =>
    veiled(row(ROCK, 170 + i * 5, 200, 440)),
  ).flat()
  const mean = pixels.reduce((sum, { off }) => sum + off, 0) / pixels.length
  assert.ok(pixels.length > 200, `the rock hides the place ${pixels.length} pixels aim at`)
  assert.ok(mean < ROCK_ALONG, `read ${mean} pixels away on the mean`)
  for (const { reads } of pixels) assert.ok(reads < 22, `${reads} reads`)
})

// The pixels of a row beside what hides the bed all read the one place at its edge. Told where that texel lies as elsewhere, each column of a
// display larger than the image kept the images shifted its way, and the bed stood in teeth, a column out of two.
test('beside what hides the bed the place told takes the shift of the image out along the row, and there alone', () => {
  const shots = [
    [0.4, -0.2],
    [-0.3, 0.45],
  ].map((jitter) => ({ ...POLE, nearest: 0, jitter }))
  const [hidden, open] = [[], []] as [boolean[], boolean[]]
  for (const y of [182, 195, 208]) {
    const [one, two] = shots.map((shot) => row(shot, y, 262, 318))
    one!.forEach((p, i) => {
      if (p.covered || p.meets) return
      const other = two![i]!
      // The way is up the image, all but upright: what lies along the row is the image's shift itself.
      const taken = [p, other].every(
        ({ place }, k) => Math.abs(place[0]! - shots[k]!.jitter[0]!) < 0.03,
      )
      const down = Math.abs(p.place[1]! - other.place[1]!) < 0.03
      if (p.veiled) hidden.push(taken && down)
      else open.push(!taken && p.place.every((far, axis) => far === other.place[axis]))
    })
  }
  // At the very edge of the pole a pixel or two fall on either side.
  for (const [pixels, least] of [
    [hidden, 15],
    [open, 60],
  ] as const) {
    const right = pixels.filter(Boolean).length
    assert.ok(pixels.length > least && right >= 0.85 * pixels.length, `${right}/${pixels.length}`)
  }
})
