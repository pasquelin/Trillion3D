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
// Each kind's line prints beside them what the reflections' front layer held (`front`, `frontReading`): which
// stage loses a pane's reflection where a claim fails.
//
//   node bench/dawn/proofs.ts tests/gpu/reflections/glass.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { GlassKind, GlassReading } from './glassPage.ts'
import type { FrontReading } from './glassTraced.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import {
  MODEL_FLAG,
  SURFACE_MODEL_MASK,
} from '../../../packages/sdk-browser/src/materials/surface/surfaceModelWord.ts'

/** The Pearson correlation of two series, and the mean magnitude of the first. */
function correlate(x: number[], y: number[]) {
  const n = x.length
  const [mx, my] = [mean(x), mean(y)]
  let sxy = 0,
    sxx = 0,
    syy = 0
  for (let k = 0; k < n; k++) {
    sxy += (x[k] - mx) * (y[k] - my)
    sxx += (x[k] - mx) ** 2
    syy += (y[k] - my) ** 2
  }
  return {
    r: sxy / Math.sqrt(sxx * syy || 1),
    mean: mean(x.map(Math.abs)),
  }
}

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

/** The half-side of the square of pixels a ray's footprint reads, around the pixel it meets. */
const SOFT = 1

/** `checkGlass`'s correlation of a change at the pixels of pairs with the change where their rays meet. */
type Follows = (
  pairs: [number, number][],
  near: [number[], number[]],
  then: [number[], number[]],
  read: (values: number[], p: number) => number[],
) => { r: number; mean: number }

/** A pixel's radiance in the front layer's traced texture (`glassTraced.ts`), three channels a pixel. */
const tracedAt = (rgb: number[], p: number) => [rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2]]

/**
 * Where a pane's reflection is lost, read in the front layer (`glassTraced.ts`), null where the engine made none: of A's
 * pixels that see B (the full scene) and of B's that see the floor (B alone), the share the front pass wrote as a surface
 * that reflects (`reflecting`, the physical model's flag) and the share the trace answered with light (`answered`); whether
 * the trace's radiance at A follows B's pane and base (`pane`, `base`) and B's follows what its ray meets (`alone`), as the
 * image's own readings do. The first reading far from one names the stage:
 *  - `reflecting` near 0: the front pass never wrote the pane as reflecting (`fsFront`, `blend/frontStageWgsl.ts`);
 *  - `answered` near 0: the trace left the front surface untraced (`frame.front`, its tiles, `trace/trace.ts`);
 *  - `pane`, `base` or `alone` r near 0: the rays do not meet what they must (the march, its refusals, the scene stage);
 *  - those high, the image's near 0: the pane's fragment does not read the trace (`forwardFront`, `forward.ts`).
 */
function frontReading(reading: GlassReading, follows: Follows) {
  const { front, images, seesPane, seesBase, seesFloor } = reading
  const { full, tinted, rebased, alone } = front ?? {}
  if (!full || !tinted || !rebased || !alone) return null
  const share = (pairs: [number, number][], test: (p: number) => boolean) =>
    pairs.filter(([p]) => test(p)).length / Math.max(pairs.length, 1)
  const reflects = (f: FrontReading) => (p: number) =>
    (f.flags[p] & SURFACE_MODEL_MASK) === MODEL_FLAG.physical
  const lit = (f: FrontReading) => (p: number) => maxOf(tracedAt(f.rgb, p)) > 0
  const sees = [...seesPane, ...seesBase]
  // B's traced radiance against the image where its ray meets the floor: each read less nothing.
  const none = (values: number[]) => values.map(() => 0)
  return {
    sizes: full.sizes,
    reflecting: [share(sees, reflects(full)), share(seesFloor, reflects(alone))],
    answered: [share(sees, lit(full)), share(seesFloor, lit(alone))],
    pane: follows(seesPane, [full.rgb, tinted.rgb], [images.full, images.tinted], tracedAt),
    base: follows(seesBase, [full.rgb, rebased.rgb], [images.full, images.rebased], tracedAt),
    alone: follows(
      seesFloor,
      [alone.rgb, none(alone.rgb)],
      [images.alone, none(images.alone)],
      tracedAt,
    ),
  }
}

/** The kinds of transparent surface the one chain meets: each is a pane the others reflect. */
const KINDS: GlassKind[] = ['blend', 'transmission', 'water']

/** The reading of one kind's page, checked: every image held, then the three claims above. */
function checkGlass(result: Partial<GlassReading> & { error?: string; errors?: string[] }) {
  assert.equal(result.error, undefined, result.error)
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.held, [true, true, true, true, true], 'every image is held')
  // With no error, the page filled every field.
  const { images, seesPane, seesBase, seesFloor, behindPane, size } = result as GlassReading
  /** A pixel's channels, the mean of the `2 · soft + 1` square around it (a ray's footprint). */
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
  /** The correlation of what `near` differs from `far` at the pixels of `pairs` (each read by `read`: an image's
   *  channels, or the front layer's traced radiance), with what `then` differs from `now` at the pixel each one's ray meets. */
  const follows = (
    pairs: [number, number][],
    [near, far]: [number[], number[]],
    [then, now]: [number[], number[]],
    read: (values: number[], p: number) => number[] = pixel,
  ) => {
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
    return correlate(here, there)
  }
  // The same scene with B's pane another colour, then with B's base another: what A shows of each
  // changes as each changes where A's ray meets it.
  const pane = follows(seesPane, [images.full, images.tinted], [images.full, images.tinted])
  const base = follows(seesBase, [images.full, images.rebased], [images.full, images.rebased])
  // B alone: what a pixel shows is what lies behind it and what its ray meets — the floor and the
  // bases, which lie in the image where the ray lands: any streak of its own pixels breaks the fit.
  const channels = [0, 1, 2].map((k) => {
    const shown: number[] = [],
      behind: number[] = [],
      met: number[] = []
    for (const [p, h] of seesFloor) {
      shown.push(pixel(images.alone, p)[k])
      behind.push(pixel(images.bare, p)[k])
      met.push(pixel(images.alone, h, SOFT)[k])
    }
    return explained(shown, behind, met)
  })
  const alone = minOf(channels)
  console.log(
    JSON.stringify({
      pane: [seesPane.length, pane],
      base: [seesBase.length, base],
      alone: [seesFloor.length, alone],
      front: frontReading(result as GlassReading, follows),
    }),
  )
  assert.ok(seesPane.length > 300 && seesBase.length > 100 && seesFloor.length > 100)
  assert.ok(pane.mean > 1 && base.mean > 1, `B changes what A shows: ${pane.mean}, ${base.mean}`)
  assert.ok(pane.r > 0.9, `A follows B's pane as composited: ${pane.r}`)
  assert.ok(base.r > 0.9, `A follows B's base as composited: ${base.r}`)
  assert.ok(alone > 0.9, `B alone shows what lies behind it and what its ray meets: ${alone}`)
  // B's base behind B's pane: drawn, green over the grey floor.
  const green = behindPane.filter((p) => {
    const [r, g, b] = pixel(images.full, p)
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
