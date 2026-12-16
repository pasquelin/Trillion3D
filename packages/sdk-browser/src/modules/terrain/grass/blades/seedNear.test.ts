// The near rings (`seedWgsl.ts`, its twin `seed.ts`): a finer lattice near the eye whose blades sum to a
// density rising as 1/d toward it, back to the variety's own with no step, the same blades at the same
// places and sizes from any eye, coming and going by a fade, none of the added ones in the shadows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { smoothstep } from '../../../../../../math/src/scalar/reals.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { BLADE_NEAR_FADE, bladeNearFadeWgsl } from './seedWgsl.ts'
import { bladeShadowSeedValues } from './shadow.ts'
import { bladeSpace, createBladeSpace, localBlades } from './blade.ts'
import {
  BLADE_NEAR_COVER,
  BLADE_SILHOUETTE,
  bladeKey,
  bladeLeaf,
  bladeLevelSeed,
  bladeNearDensity,
  bladeNearFade,
  bladeSeed,
  bladeSeedValues,
  createBladeSeedValues,
  ringRadius,
  type BladeSeed,
  type BladeSeedValues,
  type GroundRead,
} from './seed.ts'
import { meadowAround, SEED, variety, view } from './seed.fixture.ts'

const EYE: [number, number, number] = [500.3, 1.7, 500.6]
const blades = variety()

/** The seeding's values from `eye`, its height over a flat meadow, `focal` 600, looking a little
 *  down. */
const valuesFrom = (eye = EYE, fields: Record<string, unknown> = {}) =>
  bladeSeedValues(
    { ...blades, ...fields },
    1,
    SEED,
    view(eye, [1, -0.2, 0.3], 600, { lift: eye[1] }),
    [0, 0],
  )!

/** Every blade the rings keep within `reach` metres of the eye, by its key (`bladeKey`): each level's
 *  leaves walked over the square that holds them there. */
function sownWithin(uni: BladeSeedValues, ground: GroundRead, reach: number) {
  const kept = new Map<string, BladeSeed>()
  for (let k = -uni.fine; k <= 0; k++) {
    const size = uni.cell * 2 ** k,
      half = Math.min(reach, k < 0 ? ringRadius(uni, k) : reach) + 2 * size
    const x0 = Math.floor((uni.eye[0] - half) / size),
      x1 = Math.floor((uni.eye[0] + half) / size),
      z0 = Math.floor((uni.eye[2] - half) / size),
      z1 = Math.floor((uni.eye[2] + half) / size)
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        if (!bladeLeaf(uni, x, z, k)) continue
        const s = bladeLevelSeed(uni, ground, x, z, k)
        if (s.kept && s.distance < reach) kept.set(bladeKey(uni, x, z, k), s)
      }
  }
  return kept
}

/** The density the near rings ask at `d`, as a multiple of the variety's, from its law alone. */
const asked = (uni: BladeSeedValues, d: number) =>
  Math.min(
    uni.nearMost,
    1 +
      Math.max(uni.nearSpan / d - 1, 0) *
        (1 - smoothstep(Math.min(Math.max((d - uni.nearEnd / 2) / (uni.nearEnd / 2), 0), 1))),
  )

/** Blades a square metre the variety grows where the layer weighs 1. */
const OWN = blades.density / 100

test('the near rings follow the cover asked: their span from the leaf area, their end within the pixel and the first ring', () => {
  const uni = valuesFrom()
  const { height, width } = blades.blades
  const leaf = OWN * 0.25 * (height[0] + height[1]) * (width[0] + width[1]) * 0.55
  const span = (-Math.log(1 - BLADE_NEAR_COVER) * EYE[1]) / (leaf * BLADE_SILHOUETTE)
  assert.ok(Math.abs(uni.nearSpan - span) < 1e-9 * span, `${uni.nearSpan} for ${span}`)
  // The mean blade narrows to a pixel at 0.0065 · 600 = 3.9 m, nearer than the span.
  assert.ok(Math.abs(uni.nearEnd - 0.5 * (width[0] + width[1]) * 600) < 1e-9)
  assert.equal(uni.fine, 3)
  for (let j = 1; j <= uni.fine; j++) assert.ok(ringRadius(uni, -j) <= uni.d0 * 2 ** -j)
  // None where the blades already hide the ground, nor where the eye stands past the near zone.
  assert.equal(valuesFrom(EYE, { nearCover: 0 }).fine, 0)
  assert.equal(valuesFrom([500.3, 30, 500.6]).fine, 0)
  assert.ok(valuesFrom(EYE, { nearCover: 0.9 }).nearSpan > uni.nearSpan)
})

test('a stretched terrain’s near zone is, in the world’s metres, the one of a terrain not stretched', () => {
  const world = valuesFrom()
  assert.ok(world.fine > 0)
  const space = createBladeSpace()
  for (const [sx, sy, sz] of [
    [2, 1, 2],
    [2, 0.5, 3],
    [0.5, 1, 0.5],
  ] as const) {
    assert.ok(bladeSpace(space, [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, 0, 1]))
    const across = space.across
    // The eye in the terrain's local metres, its lift over `across` (`bladesFrame.ts`), the
    // variety in local metres (`localBlades`).
    const eye: [number, number, number] = [EYE[0] / sx, EYE[1] / sy, EYE[2] / sz]
    const local = bladeSeedValues(
      localBlades(blades, space),
      1,
      SEED,
      { ...view(eye, [1, -0.2, 0.3], 600, { lift: EYE[1] / across }), axes: space.axes },
      [0, 0],
    )!
    const near = (v: BladeSeedValues, k: number) => [
      v.nearSpan * k,
      v.nearEnd * k,
      ...v.nearRadius.map((r) => r * k),
    ]
    assert.equal(local.fine, world.fine, `${sx}, ${sy}, ${sz}`)
    const got = near(local, across),
      want = near(world, 1)
    for (let i = 0; i < want.length; i++)
      assert.ok(
        Math.abs(got[i]! - want[i]!) < 1e-9 * Math.max(want[i]!, 1),
        `${sx}, ${sy}, ${sz}: ${got} for ${want}`,
      )
  }
})

test('the blades sown near the eye follow the density asked, tranche by tranche, the variety’s own past the near zone', () => {
  const uni = valuesFrom()
  const kept = sownWithin(uni, meadowAround(EYE[0], EYE[2]), 12)
  const bands = [1.8, 2.2, 2.6, 3.0, 3.4, 3.9, 5, 8, 12]
  for (let b = 0; b + 1 < bands.length; b++) {
    const lo = bands[b]!,
      hi = bands[b + 1]!
    // The ground between two distances from the eye: 2π d dd, d counted from the eye.
    let expected = 0
    const steps = 400
    for (let i = 0; i < steps; i++) {
      const d = lo + ((i + 0.5) / steps) * (hi - lo)
      expected += OWN * asked(uni, d) * 2 * Math.PI * d * ((hi - lo) / steps)
    }
    // A dithered blade covers the share of it drawn.
    let count = 0
    for (const s of kept.values()) if (s.distance >= lo && s.distance < hi) count += 1 - s.fade
    assert.ok(
      Math.abs(count / expected - 1) < 0.06,
      `${count.toFixed(0)} blades from ${lo} to ${hi} m for ${expected.toFixed(0)}`,
    )
  }
  // Within the near zone the blades are many times the variety's own; past it, its own.
  assert.ok(asked(uni, 2) > 20 && asked(uni, uni.nearEnd) === 1)
})

test('a near level covers its share exactly, its blades whole where it keeps them all, its band as wide whatever its share; the shader as its twin', () => {
  const run = shaderRun<{ bladeNearFade(keep: number, u: number): number }>(
    wgslModule(bladeNearFadeWgsl),
    ['bladeNearFade'],
    {},
  )
  const count = 4096
  for (const keep of [0, 0.01, 0.1, 0.25, 0.5, 0.8, 0.9, 0.99, 1]) {
    let covered = 0,
      kept = 0,
      cut = 0
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count,
        fade = bladeNearFade(keep, u)
      assert.ok(Math.abs(run.bladeNearFade(keep, u) - fade) < 1e-6, `${keep}, ${u}`)
      if (fade >= 1) continue
      kept++
      covered += 1 - fade
      if (fade > 0) cut++
    }
    assert.ok(Math.abs(covered / count - keep) < 1e-3, `${covered / count} covered for ${keep}`)
    // The whole never more than the share, the kept never more than half a band past it.
    assert.ok(kept - cut <= keep * count + 1, `${kept - cut} whole for ${keep}`)
    assert.ok(kept <= (keep + BLADE_NEAR_FADE / 2) * count + 1, `${kept} kept for ${keep}`)
    assert.ok(cut <= BLADE_NEAR_FADE * count + 1, `${cut} cut for ${keep}`)
  }
  // A level keeping all its blades draws them whole, one keeping none draws none.
  for (let i = 0; i < count; i++) {
    assert.equal(bladeNearFade(1, i / count), 0)
    assert.equal(bladeNearFade(0, i / count), 1)
  }
  // A blade's share moves by at most ten times its level's — the band as wide whatever the
  // share —, but by its ends, where the band is cut at an end of the hashes.
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count
    for (let keep = 0.05; keep < 0.95; keep += 0.01) {
      const step = Math.abs(bladeNearFade(keep + 0.001, u) - bladeNearFade(keep, u))
      assert.ok(step <= 0.01, `${step} at ${keep} for ${u}`)
    }
  }
})

test('the density asked joins the variety’s own at the near end with no step, its levels summing to it', () => {
  const uni = valuesFrom()
  let last = bladeNearDensity(uni, EYE[1])
  for (let d = EYE[1]; d < 2 * uni.nearEnd; d += 0.001) {
    const now = bladeNearDensity(uni, d)
    assert.ok(Math.abs(now - asked(uni, d)) < 1e-9, `${now} at ${d} m for ${asked(uni, d)}`)
    assert.ok(Math.abs(now - last) < 0.05, `a step of ${now - last} at ${d} m`)
    assert.ok(now <= last + 1e-12, `rising at ${d} m`)
    last = now
  }
  assert.equal(bladeNearDensity(uni, uni.nearEnd), 1)
  // Counted, a dithered blade by the share of it drawn: the blades a square metre just within the
  // end are the law's, just past it the variety's own.
  const kept = sownWithin(uni, meadowAround(EYE[0], EYE[2]), uni.nearEnd + 1)
  const per = (lo: number, hi: number) => {
    let count = 0
    for (const s of kept.values()) if (s.distance >= lo && s.distance < hi) count += 1 - s.fade
    return count / (Math.PI * (hi * hi - lo * lo))
  }
  const lo = uni.nearEnd - 0.4,
    within = per(lo, uni.nearEnd),
    law = (OWN * (asked(uni, lo) + 4 * asked(uni, lo + 0.2) + asked(uni, uni.nearEnd))) / 6,
    past = per(uni.nearEnd, uni.nearEnd + 0.4)
  assert.ok(Math.abs(within / law - 1) < 0.12, `${within} a m² within the end for ${law}`)
  assert.ok(Math.abs(past / OWN - 1) < 0.1, `${past} a m² past the end`)
})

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

test('the density asked moves with no step as the eye rises or the view zooms', () => {
  const short = variety({}, { width: [0.02, 0.04], height: [0.03, 0.06] })
  const at = (lift: number, focal: number) =>
    bladeSeedValues(
      short,
      1,
      SEED,
      view([500.3, lift, 500.6], [1, -0.2, 0.3], focal, { lift }),
      [0, 0],
    )!
  /** The density asked a horizontal `h` metres from the eye, its height counted. */
  const asked = (uni: BladeSeedValues, h: number) => bladeNearDensity(uni, Math.hypot(h, uni.lift))
  const close = (a: number, b: number, what: string) =>
    assert.ok(Math.abs(a - b) <= 0.03 * Math.max(a, b) + 0.02, `${a} to ${b}, ${what}`)
  for (const focal of [600, 1080, 1870]) {
    let last = at(0.05, focal)
    for (let lift = 0.05; lift < 20; lift *= 1.0005) {
      const now = at(lift, focal)
      for (const h of [0.3, 1, 3])
        close(asked(last, h), asked(now, h), `${h} m out, the eye rising to ${lift} m`)
      last = now
    }
  }
  for (const lift of [0.5, 1.309, 1.7, 11.4]) {
    let last = at(lift, 200)
    for (let focal = 200; focal < 4000; focal *= 1.0005) {
      const now = at(lift, focal)
      for (const h of [0.3, 1, 3])
        close(asked(last, h), asked(now, h), `${h} m out, the focal ${focal} from ${lift} m`)
      last = now
    }
  }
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
