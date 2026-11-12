// Two glass panes facing each other at an angle, over a floor, each with an opaque base (`glassPage.ts`):
// the one reflection chain meets a blended surface as it meets a wall.
//
//  - pane A's pixels whose exact mirror ray meets pane B, and those whose ray meets B's base, change
//    with B as B is composited where the ray lands: the difference B makes in A's pixel follows the
//    difference it makes at the pixel the ray meets (a correlation near one over every channel);
//  - pane B, alone, reflects the floor and the bases only: its pixel's difference from the same image
//    without it follows what the ray meets, and no streak of its own pixels runs along it;
//  - B's base, an opaque surface behind the glass, is drawn, never culled by the glass in front.
//
// Each claim is read against its noise, what two opens of one scene differ by (`againstNoise`): a scene
// whose change that noise would hide fails on it first, so a claim that fails past it is the engine's.
// Each kind's line prints beside them what the reflections' front layer held (`front`, `frontReading`):
// which stage loses a pane's reflection where a claim fails.
//
//   node bench/dawn/proofs.ts tests/gpu/reflections/glass.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { GlassKind, GlassReading } from './glassPage.ts'
import type { FrontReading } from './glassTraced.ts'
import { aloneSplit, darkPattern } from './glassAlone.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import {
  MODEL_FLAG,
  SURFACE_MODEL_MASK,
} from '../../../packages/sdk-browser/src/materials/surface/surfaceModelWord.ts'

/** What each claim asks: the correlation of a change at the panes' pixels with the change where their rays meet, the share of B's
 *  image what lies behind it and what its ray meets explain — and what the noise of two opens must leave a claim before it is read. */
const FOLLOWS = 0.9

/** The Pearson correlation of two series, the mean magnitude of the first, and its gain on the second (the slope of the first
 *  against it): a pane that shows what its ray meets at the scale the base shows it has the base's gain. */
function correlate(x: number[], y: number[]) {
  const n = x.length
  const [mx, my] = [mean(x), mean(y)]
  let [sxy, sxx, syy] = [0, 0, 0]
  for (let k = 0; k < n; k++) {
    sxy += (x[k] - mx) * (y[k] - my)
    sxx += (x[k] - mx) ** 2
    syy += (y[k] - my) ** 2
  }
  return {
    r: sxy / Math.sqrt(sxx * syy || 1),
    mean: mean(x.map(Math.abs)),
    gain: sxy / (syy || 1),
  }
}

/** The variance of a series about its mean `m`. */
const variance = (x: number[], m = mean(x)) => mean(x.map((v) => (v - m) ** 2))

/** The share of a reading's variance (`signal`) its noise's variance (`noise`) leaves, at least zero. */
const kept = (signal: number, noise: number) => Math.max(0, 1 - noise / (signal || 1))

/** The share of the variance of `y` that `a·u + b·v + c` explains, by least squares (R²). */
function explained(y: number[], u: number[], v: number[]) {
  const rows = y.map((_, k) => [u[k], v[k], 1])
  const normal = [0, 1, 2].map((i) =>
    [0, 1, 2].map((j) => rows.reduce((s, r) => s + r[i] * r[j], 0)),
  )
  const rhs = [0, 1, 2].map((i) => rows.reduce((s, r, k) => s + r[i] * y[k], 0))
  // Gauss–Jordan on the 3 × 3 normal equations.
  for (let i = 0; i < 3; i++) {
    const pivot = normal[i][i] || 1e-12
    for (let j = 0; j < 3; j++)
      if (j !== i) {
        const f = normal[j][i] / pivot
        for (let k = 0; k < 3; k++) normal[j][k] -= f * normal[i][k]
        rhs[j] -= f * rhs[i]
      }
  }
  const [a, b, c] = rhs.map((value, i) => value / (normal[i][i] || 1e-12))
  const average = mean(y)
  let residual = 0,
    total = 0
  y.forEach((value, k) => {
    residual += (value - (a * u[k] + b * v[k] + c)) ** 2
    total += (value - average) ** 2
  })
  return 1 - residual / (total || 1)
}

/** What a claim correlates: a change at the pairs' pixels (`here`) and where each one's ray meets (`there`), three channels a pixel. */
type Changes = { here: number[]; there: number[] }

/**
 * A claim's correlation (`correlate` of `signal`) beside the noise of two opens of one scene (`noise`: the same reading between the
 * scene and itself opened again): the noise's mean magnitude at the pixels read (`floor`), and the correlation it leaves the claim
 * at most (`ceiling`) — two copies of one signal, each with a noise of its own, correlate by the square root of the shares of their
 * variances the noise leaves, multiplied. The change at the panes' pixels is the one read there, or, with `gain`, the change where
 * the rays meet at that gain plus the noise: the pane's change as A shows the base's, so that a reflection the engine loses is not
 * taken for a change too weak for its noise.
 */
function againstNoise(signal: Changes, noise: Changes, gain?: number) {
  const [there, still] = [variance(signal.there), variance(noise.here)]
  const here = gain === undefined ? variance(signal.here) : gain ** 2 * there + still
  return {
    ...correlate(signal.here, signal.there),
    floor: mean(noise.here.map(Math.abs)),
    ceiling: Math.sqrt(kept(here, still) * kept(there, variance(noise.there))),
  }
}

/** One image's noise, from what two opens of it differ by: that difference carries a noise twice over, its variance doubled. */
const once = ({ here, there }: Changes): Changes => ({
  here: here.map((v) => v * Math.SQRT1_2),
  there: there.map((v) => v * Math.SQRT1_2),
})

/** The half-side of the square of pixels a ray's footprint reads, around the pixel it meets. */
const SOFT = 1

/** A pixel's radiance in the front layer's traced texture (`glassTraced.ts`), three channels a pixel. */
const tracedAt = (rgb: number[], p: number) => [rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2]]

/** How the claims read the images of `size`: a pixel's channels (`pixel`, the mean of the `2 · soft + 1` square around it: a ray's
 *  footprint), and what two images differ by at the pixels of pairs and where their rays meet (`changes`). */
function readersOf(size: [number, number]) {
  const pixel = (image: number[], p: number, soft = 0) => {
    const sum = [0, 0, 0]
    let count = 0
    for (let v = -soft; v <= soft; v++)
      for (let u = -soft; u <= soft; u++) {
        const x = (p % size[0]) + u,
          y = Math.floor(p / size[0]) + v
        if (x < 0 || y < 0 || x >= size[0] || y >= size[1]) continue
        for (let k = 0; k < 3; k++) sum[k] += image[(y * size[0] + x) * 4 + k]
        count++
      }
    return sum.map((value) => value / count)
  }
  /** What `near` differs from `far` at the pixels of `pairs` (each read by `read`: an image's channels, or the front layer's traced
   *  radiance), beside what `then` differs from `now` at the pixel each one's ray meets. */
  const changes = (
    pairs: [number, number][],
    [near, far]: [number[], number[]],
    [then, now]: [number[], number[]],
    read: (values: number[], p: number) => number[] = pixel,
  ): Changes => {
    const here: number[] = [],
      there: number[] = []
    for (const [p, h] of pairs) {
      const a = read(near, p),
        b = read(far, p),
        c = pixel(then, h, SOFT),
        d = pixel(now, h, SOFT)
      for (let k = 0; k < 3; k++) {
        here.push(a[k] - b[k])
        there.push(c[k] - d[k])
      }
    }
    return { here, there }
  }
  return { pixel, changes }
}
type Readers = ReturnType<typeof readersOf>

/**
 * B alone: what a pixel shows is what lies behind it and what its ray meets — the floor and the bases, which lie in the image where
 * the ray lands: any streak of its own pixels breaks the fit. The least share of a channel's variance the fit explains (`fit`), and
 * the least the noise of B alone's two opens leaves (`ceiling`).
 */
function aloneFit({ images, seesFloor }: GlassReading, { pixel }: Readers) {
  const channels = [0, 1, 2].map((k) => {
    const shown: number[] = [],
      behind: number[] = [],
      met: number[] = [],
      noise: number[] = []
    for (const [p, h] of seesFloor) {
      const value = pixel(images.alone, p)[k]
      shown.push(value)
      behind.push(pixel(images.bare, p)[k])
      met.push(pixel(images.alone, h, SOFT)[k])
      noise.push((value - pixel(images.aloneAgain, p)[k]) * Math.SQRT1_2) // one open's (`once`)
    }
    return { fit: explained(shown, behind, met), ceiling: kept(variance(shown), variance(noise)) }
  })
  return { fit: minOf(channels.map((c) => c.fit)), ceiling: minOf(channels.map((c) => c.ceiling)) }
}

/**
 * Where a pane's reflection is lost, read in the front layer (`glassTraced.ts`), null where the engine made none: of A's
 * pixels that see B (the full scene) and of B's that see the floor (B alone), the share the front pass wrote as a surface
 * that reflects (`reflecting`, the physical model's flag) and the share the trace answered with light (`answered`); whether
 * the trace's radiance at A follows B's pane and base (`pane`, `base`) and B's follows what its ray meets (`alone`), as the
 * image's own readings do, each against its noise (`againstNoise`). The first reading far from one names the stage:
 *  - `reflecting` near 0: the front pass never wrote the pane as reflecting (`fsFront`, `blend/frontStageWgsl.ts`);
 *  - `answered` near 0: the trace left the front surface untraced (`frame.front`, its tiles, `trace/trace.ts`);
 *  - `pane`, `base` or `alone` r near 0: the rays do not meet what they must (the march, its refusals, the scene stage);
 *  - those high, the image's near 0: the pane's fragment does not read the trace (`forwardFront`, `forward.ts`).
 * And B alone's rays by what they meet (`split`, `glassAlone.ts`), A's and B's dark pixels by where they lie (`dark`, `darkPattern`).
 */
function frontReading(reading: GlassReading, { changes, pixel }: Readers) {
  const { front, images, seesPane, seesBase, seesFloor } = reading
  const { full, glowing, rebased, alone, again, aloneAgain } = front ?? {}
  if (!full || !glowing || !rebased || !alone || !again || !aloneAgain) return null
  const share = (pairs: [number, number][], test: (p: number) => boolean) =>
    pairs.filter(([p]) => test(p)).length / Math.max(pairs.length, 1)
  const reflects = (f: FrontReading) => (p: number) =>
    (f.flags[p] & SURFACE_MODEL_MASK) === MODEL_FLAG.physical
  const lit = (f: FrontReading) => (p: number) => maxOf(tracedAt(f.rgb, p)) > 0
  const sees = [...seesPane, ...seesBase]
  const darkOf = (pairs: [number, number][], f: FrontReading) =>
    darkPattern(pairs, f.rgb, reflects(f), reading.size, tracedAt)
  // The traced radiance at A against the image, both between the full scene and `other` (`traced`, `image`).
  const between = (pairs: [number, number][], traced: FrontReading, image: number[]) =>
    changes(pairs, [full.rgb, traced.rgb], [images.full, image], tracedAt)
  // B's traced radiance against the image where its ray meets the floor: each read less nothing, its noise one open's.
  const none = (values: number[]) => values.map(() => 0)
  const aloneOf = (other: number[], image: number[]) =>
    changes(seesFloor, [alone.rgb, other], [images.alone, image], tracedAt)
  const base = againstNoise(
    between(seesBase, rebased, images.rebased),
    between(seesBase, again, images.again),
  )
  return {
    sizes: full.sizes,
    reflecting: [share(sees, reflects(full)), share(seesFloor, reflects(alone))],
    answered: [share(sees, lit(full)), share(seesFloor, lit(alone))],
    pane: againstNoise(
      between(seesPane, glowing, images.glowing),
      between(seesPane, again, images.again),
      base.gain,
    ),
    base,
    alone: againstNoise(
      aloneOf(none(alone.rgb), none(images.alone)),
      once(aloneOf(aloneAgain.rgb, images.aloneAgain)),
    ),
    split: aloneSplit(seesFloor, [alone.rgb, images.alone], reading.size, { pixel, tracedAt }),
    dark: [darkOf(sees, full), darkOf(seesFloor, alone)],
  }
}

/** The kinds of transparent surface the one chain meets: each is a pane the others reflect. */
const KINDS: GlassKind[] = ['blend', 'transmission', 'water']

/** The reading of one kind's page, checked: every image held, then the three claims above, each after its noise. */
function checkGlass(result: Partial<GlassReading> & { error?: string; errors?: string[] }) {
  assert.equal(result.error, undefined, result.error)
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.held, [true, true, true, true, true, true, true], 'every image is held')
  // With no error, the page filled every field.
  const reading = result as GlassReading
  const readers = readersOf(reading.size)
  const { images, seesPane, seesBase, seesFloor, behindPane } = reading
  // The same scene with B's pane glowing, then with B's base another colour: what A shows of each changes as each changes where
  // A's ray meets it; the noise of each, the same reading between the scene and itself opened again.
  const between = (pairs: [number, number][], other: number[]) =>
    readers.changes(pairs, [images.full, other], [images.full, other])
  const base = againstNoise(between(seesBase, images.rebased), between(seesBase, images.again))
  const pane = againstNoise(
    between(seesPane, images.glowing),
    between(seesPane, images.again),
    base.gain,
  )
  const alone = aloneFit(reading, readers)
  console.log(
    JSON.stringify({
      pane: [seesPane.length, pane],
      base: [seesBase.length, base],
      alone: [seesFloor.length, alone],
      front: frontReading(reading, readers),
    }),
  )
  assert.ok(seesPane.length > 300 && seesBase.length > 100 && seesFloor.length > 100)
  assert.ok(pane.mean > 1 && base.mean > 1, `B changes what A shows: ${pane.mean}, ${base.mean}`)
  // Each claim after its scene: a change the noise of two opens would hide proves nothing, either way. The base's first, whose
  // gain the pane's scene is read at.
  const claims = [
    ['base', base.ceiling, base.r, "A follows B's base as composited"],
    ['pane', pane.ceiling, pane.r, "A follows B's pane as composited"],
    ['alone', alone.ceiling, alone.fit, 'B alone shows what lies behind it and what its ray meets'],
  ] as const
  for (const [name, ceiling, value, claim] of claims) {
    assert.ok(ceiling > FOLLOWS, `the ${name}'s scene stands above its noise: ${ceiling} at most`)
    assert.ok(value > FOLLOWS, `${claim}: ${value} of ${ceiling}`)
  }
  // B's base behind B's pane: drawn, green over the grey floor.
  const green = behindPane.filter((p) => {
    const [r, g, b] = readers.pixel(images.full, p)
    return g > r + 20 && g > b + 20
  })
  assert.ok(behindPane.length > 100)
  assert.ok(green.length >= 0.9 * behindPane.length, `${green.length} of ${behindPane.length}`)
}

for (const kind of KINDS)
  test(`a ${kind} pane reflects the neighbouring pane and its base, never itself`, async () => {
    const page = (await loadPage(
      resolve(import.meta.dirname, 'glassPage.ts'),
      'reflectionGlass',
    )) as typeof import('./glassPage.ts')
    checkGlass(await runOnDawn(page.run, kind))
  })
