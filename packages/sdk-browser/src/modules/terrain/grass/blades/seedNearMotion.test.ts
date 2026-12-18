// The near rings' blades as the eye moves (`seedWgsl.ts`, its twin `seed.ts`): the same blades at the
// same places and sizes from any eye, coming and going by a fade, their size the variety's, none of
// the added ones in the shadows, each ring kept within its tiles.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bladeShadowSeedValues } from './shadow.ts'
import {
  bladeNearDensity,
  bladeSeed,
  bladeSeedValues,
  createBladeSeedValues,
  type BladeSeed,
} from './seed.ts'
import { meadowAround, SEED, variety, view } from './seed.fixture.ts'
import { EYE, valuesFrom, sownWithin } from './seedNear.fixture.ts'

test('an eye moving a fraction of a cell keeps every blade at its place and size; one taken or let go is nearly the ground’s colour', () => {
  const ground = meadowAround(EYE[0], EYE[2])
  const before = valuesFrom()
  const finest = before.cell * 2 ** -before.fine
  const a = sownWithin(before, ground, before.nearEnd)
  for (const step of [0.25 * finest, 0.5 * finest, 0.25 * before.cell]) {
    const after = valuesFrom([EYE[0] + step, EYE[1], EYE[2] + 0.5 * step])
    const b = sownWithin(after, ground, before.nearEnd - 1)
    let toggled = 0,
      seen = 0,
      faint = 1
    for (const [id, s] of b) {
      const t = a.get(id)
      if (t) {
        assert.deepEqual(
          [s.root, s.height, s.width, s.packed],
          [t.root, t.height, t.width, t.packed],
          `blade ${id} moved`,
        )
        continue
      }
      toggled++
      seen += 1 - s.fade
      faint = Math.min(faint, s.fade)
    }
    for (const [id, t] of a)
      if (t.distance < before.nearEnd - 1.1 && !b.has(id)) {
        toggled++
        seen += 1 - t.fade
        faint = Math.min(faint, t.fade)
      }
    const bound = step < before.cell / 8 ? 0.8 : 0.3
    assert.ok(
      faint >= bound,
      `a blade popped at ${faint} of the ground's colour, a step of ${step} m`,
    )
    // The band keeps a blade nearly all cut past its level's share: a few more of those come or
    // go, but what the image sees taken or let go, each by the share of it drawn, is a fifth of a
    // per cent of what the blades cover.
    let cover = 0
    for (const s of b.values()) cover += 1 - s.fade
    assert.ok(toggled < 0.025 * b.size, `${toggled} of ${b.size} taken or let go`)
    assert.ok(seen < 0.002 * cover, `${seen} of ${cover} covered taken or let go`)
    let added = 0
    for (const id of b.keys()) if (!id.startsWith('0:')) added++
    assert.ok(added > 2000 && toggled > 0, `${added} added blades, ${toggled} taken or let go`)
  }
})

test('the shadows cast the variety’s own blades near the eye, none of those the near rings add', () => {
  const ground = meadowAround(EYE[0], EYE[2])
  const uni = valuesFrom()
  const shade = bladeShadowSeedValues(uni, createBladeSeedValues())
  const reach = uni.nearEnd
  const image = sownWithin(uni, ground, reach)
  // The shadows sow level 0 alone (`bladeShadowCells`), every blade the ground grows.
  const cast = new Map<string, BladeSeed>()
  const c = uni.cell
  for (let z = Math.floor((EYE[2] - reach) / c); z <= Math.floor((EYE[2] + reach) / c); z++)
    for (let x = Math.floor((EYE[0] - reach) / c); x <= Math.floor((EYE[0] + reach) / c); x++) {
      const s = bladeSeed(shade, ground, x, z, 0)
      if (s.kept) cast.set(s.root.join(','), s)
    }
  let own = 0,
    added = 0
  for (const [id, s] of image) {
    const shadow = cast.get(s.root.join(','))
    if (id.startsWith('0:')) {
      own++
      assert.ok(shadow && shadow.packed === s.packed, `the variety's blade ${id} casts`)
    } else {
      added++
      assert.equal(shadow, undefined, `the added blade ${id} casts`)
    }
  }
  assert.ok(own > 500 && added > 5 * own, `${own} of the variety's, ${added} added`)
})

test('a near blade’s height and width are the variety’s, never its distance’s nor its level’s', () => {
  const ground = meadowAround(EYE[0], EYE[2])
  const uni = valuesFrom()
  const kept = sownWithin(uni, ground, 12)
  const mean = (pick: (s: BladeSeed, own: boolean) => boolean, of: (s: BladeSeed) => number) => {
    let sum = 0,
      n = 0
    for (const [id, s] of kept)
      if (pick(s, id.startsWith('0:'))) {
        sum += of(s)
        n++
      }
    return { value: sum / n, n }
  }
  // The variety's own blades out to 12 m, as the rings sow them without the near ones.
  const midH = mean(
      (_, own) => own,
      (s) => s.height,
    ).value,
    midW = mean(
      (_, own) => own,
      (s) => s.width,
    ).value
  for (const [lo, hi] of [
    [1.7, 2.4],
    [2.4, 3],
    [3, uni.nearEnd],
  ] as const) {
    const band = (s: BladeSeed, own: boolean) => !own && s.distance >= lo && s.distance < hi
    const h = mean(band, (s) => s.height),
      w = mean(band, (s) => s.width)
    assert.ok(h.n > 300, `${h.n} blades from ${lo} to ${hi} m`)
    assert.ok(Math.abs(h.value / midH - 1) < 0.06, `height ${h.value} from ${lo} to ${hi} m`)
    assert.ok(Math.abs(w.value / midW - 1) < 0.06, `width ${w.value} from ${lo} to ${hi} m`)
  }
  // The same blade from another eye: the same in every word.
  const other = sownWithin(valuesFrom([EYE[0] + 0.7, EYE[1], EYE[2] - 0.4]), ground, 3)
  let both = 0
  for (const [id, s] of other) {
    const t = kept.get(id)
    if (!t || id.startsWith('0:')) continue
    both++
    assert.deepEqual([s.root, s.height, s.width, s.packed], [t.root, t.height, t.width, t.packed])
  }
  assert.ok(both > 1000, `${both} added blades seen from both`)
})

test('each near ring lies within its tiles, a level kept while the density asked passes it past the eye: a dense meadow keeps its cover', () => {
  for (const density of [2500, 40000])
    for (const focal of [600, 1870, 3000])
      for (const lift of [0.3, 0.8, 1.7, 3, 6]) {
        const uni = bladeSeedValues(
          variety({ density }),
          1,
          SEED,
          view([500.3, lift, 500.6], [1, -0.2, 0.3], focal, { lift }),
          [0, 0],
        )!
        const what = `density ${density}, focal ${focal}, ${lift} m`
        for (let j = 1; j <= uni.fine; j++)
          assert.ok(uni.nearRadius[j - 1]! <= uni.d0 * 2 ** -j + 1e-9, `${what}: ring −${j}`)
        // A level while `4^(j − 1)` stays under `nearSpan / lift`, the near zone past the eye.
        if (uni.fine > 0 && uni.fine < 3)
          assert.ok(
            4 ** uni.fine >= uni.nearSpan / lift,
            `${what}: level −${uni.fine + 1} left out`,
          )
      }
  // A dense meadow of short blades seen at a long focal length: its span some 16 m on two levels,
  // its end no more cut at the third level's ring (`d0 / 8`, 3.99 m) but at the second's tiles'
  // bound, `(d0 / 2) · √(lift / span)` a cell short.
  const dense = variety({ density: 40000 }, { height: [0.03, 0.06], width: [0.01, 0.016] })
  const uni = bladeSeedValues(
    dense,
    1,
    SEED,
    view([500.3, 1.7, 500.6], [1, -0.2, 0.3], 1870, { lift: 1.7 }),
    [0, 0],
  )!
  assert.ok(uni.nearSpan > 15 && uni.fine < 3, `a span of ${uni.nearSpan} m, ${uni.fine} levels`)
  const bound = (uni.d0 / 2) * Math.sqrt(uni.lift / uni.nearSpan) - uni.cell
  assert.ok(bound > uni.d0 / 8, `${bound} m`)
  assert.ok(Math.abs(uni.nearEnd - bound) < 1e-9, `the near end at ${uni.nearEnd} m`)
  assert.ok(bladeNearDensity(uni, 4) > 2, `${bladeNearDensity(uni, 4)} times the density at 4 m`)
})
