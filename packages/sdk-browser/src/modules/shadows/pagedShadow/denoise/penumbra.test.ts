// The penumbra a sun's disk spreads its shadow by where it traces no ray (`penumbraWgsl.ts`), its shipped WGSL run in
// JavaScript (`shaderRun.fixture.ts`) over a 32 × 32 target of a flat wall facing a perspective camera of a quarter turn: a
// hard edge the filtered read drew becomes a penumbra centred on it, as wide across the light as the occluder's distance
// times the tangent of the sun's angular radius, hard at the contact, wider across an oblique light, and kept to the
// receiver's own surface; the occluder's distance is read past the suns' layers, each sun's own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cross, unit, type Vec3 } from '../../../../../../math/src/vector/vectorTuple.ts'
import { dotVector3 } from '../../../../../../math/src/vector/vector.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { PN_REACH, pagedShadowPenumbraWgsl } from './penumbraWgsl.ts'
import { depthAt, wallParams } from './denoise.fixture.ts'

const SIZE = 32
/** The column the shadow ends at: the pixels left of it are in umbra. A pixel of the wall 10 from the eye is 20 / 32 wide. */
const EDGE = 16

type Sun = [x: number, y: number, z: number, tangent: number]
interface World {
  /** A sun's share at a pixel, its layer `layer`. */
  share?: (x: number, y: number, layer: number) => number
  /** The occluder's distance at a pixel, the sun's of layer `layer` (−1 where none). */
  distance?: (x: number, y: number, layer: number) => number
  /** The wall's distance from the eye at a pixel. */
  wall?: (x: number, y: number) => number
  /** The surface's normal, the view's. */
  normal?: Vec3
  suns?: Sun[]
  copy?: boolean
}

/** The penumbra's program over `world`: the suns' shares in their layers, their occluders' distances past them. */
function penumbraOf({
  share = (x) => (x < EDGE ? 0 : 1),
  distance = (x) => (x < EDGE ? 25 : -1),
  wall = () => 10,
  normal = [0, 0, 1],
  suns = [[0, 0, 1, 0.1]],
  copy = false,
}: World) {
  const layers = suns.length
  const dn = {
    ...wallParams(SIZE, [copy ? 0 : PN_REACH, copy ? 1 : 0, 0, 1]),
    extra: [layers, layers, 0, 0],
    suns: [...suns, [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]].slice(0, 4),
  }
  const run = shaderRun<{ pnSoften: (p: number[], layer: number) => number[] }>(
    pagedShadowPenumbraWgsl(),
    ['pnSoften'],
    {
      dn,
      dnDepth: { load: ([x, y]: number[]) => depthAt(wall(x!, y!)) },
      dnNormals: { load: () => [...normal, 0] },
      dnSrc: {
        load: ([x, y]: number[], layer: number) => [
          layer < layers ? share(x!, y!, layer) : distance(x!, y!, layer - layers),
          0,
          0,
          1,
        ],
      },
    },
  )
  /** The shares of row 16 from column `from` to `to`, sun `layer`'s. */
  const row = (from: number, to: number, layer = 0) =>
    Array.from({ length: to - from + 1 }, (_, i) => run.pnSoften([from + i, 16], layer)[0]!)
  return { run, row }
}

/** The pixels of `shares` strictly inside the penumbra. */
const softened = (shares: number[]) => shares.filter((v) => v > 0.02 && v < 0.98).length

/** The breadth of the penumbra `shares` cross, in pixels up to a factor: proportional to its width for one profile. */
const breadth = (shares: number[]) => shares.reduce((sum, v) => sum + v * (1 - v), 0)

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length

test('a hard edge spreads into a penumbra centred on it, its half width the occluder’s distance times the sun’s tangent', () => {
  // 25 × 0.1 = 2.5 across the light, four pixels of the wall.
  const shares = penumbraOf({}).row(4, 28)
  for (let i = 1; i < shares.length; i++)
    assert.ok(shares[i]! >= shares[i - 1]! - 1e-12, `column ${4 + i}: ${shares}`)
  const at = (x: number) => shares[x - 4]!
  assert.ok(at(11) < 0.02 && at(4) === 0, `deep in umbra: ${shares}`)
  assert.equal(at(20), 1, 'past the penumbra, the light whole')
  assert.ok(at(EDGE - 1) < 0.5 && at(EDGE) > 0.5, `the half at the edge: ${shares}`)
  assert.ok(Math.abs(at(EDGE - 1) + at(EDGE) - 1) < 0.15, `centred: ${at(EDGE - 1)}, ${at(EDGE)}`)
  const width = softened(shares)
  assert.ok(width >= 5 && width <= 8, `about 2 × 4 pixels soft: ${width} (${shares})`)
})

test('at the contact the edge stays as the filtered read drew it: a penumbra under half a pixel is none', () => {
  const contact = penumbraOf({ distance: (x) => (x < EDGE ? 0.5 : -1) }).row(10, 22)
  assert.deepEqual(contact, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
})

test('a sun of no disk, and the copy pass, leave every share as it is', () => {
  const sharp = penumbraOf({ suns: [[0, 0, 1, 0]] }).row(10, 22)
  assert.deepEqual(sharp, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
  const copied = penumbraOf({ copy: true }).row(10, 22)
  assert.deepEqual(copied, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
})

test('the penumbra is the disk across the light: an oblique light stretches it over the wall', () => {
  // The light at 45° in the plane of the row: a step along the wall is 0.71 of one across the light.
  // At 45°, 2.5 across the light spans 5.7 pixels of the wall where the square light's spans 4: each as broad as the exact one.
  for (const [light, radius] of [
    [[0, 0, 1], 4],
    [[Math.SQRT1_2, 0, Math.SQRT1_2], 4 * Math.SQRT2],
  ] as const) {
    const broad = mean(
      [0, 0.25, 0.5, 0.75].map((place) => {
        const across = (x: number) => x + 0.5 - EDGE - place
        const share = (x: number) => Math.max(0, Math.min(1, across(x) / 1.5 + 0.5))
        const distance = (x: number) => (share(x) < 1 ? 25 : -1)
        return breadth(penumbraOf({ share, distance, suns: [[...light, 0.1]] }).row(4, 28))
      }),
    )
    const exact = breadth(Array.from({ length: 25 }, (_, i) => litShare(4.5 + i - EDGE, radius)))
    assert.ok(broad > 0.85 * exact && broad < 1.1 * exact, `${light}: ${broad} against ${exact}`)
  }
})

test('the penumbra keeps to the receiver’s surface: a shadow on a farther wall does not spread onto the near one', () => {
  const walls = penumbraOf({ wall: (x) => (x < EDGE ? 20 : 10) })
  const [far, near] = walls.row(EDGE - 1, EDGE)
  assert.ok(near! > 0.999, `the near wall stays lit: ${near}`)
  assert.ok(far! < 0.001, `the far wall stays in umbra: ${far}`)
})

test('each sun reads its own occluder’s distance, past the suns’ layers', () => {
  // Sun 0 has no disk and an occluder at the contact; sun 1 a disk and an occluder 25 away.
  const two = penumbraOf({
    suns: [
      [0, 0, 1, 0],
      [0, 0, 1, 0.1],
    ],
    distance: (x, _y, sun) => (x < EDGE ? (sun ? 25 : 0.5) : -1),
  })
  const [shadow, lit] = two.row(EDGE - 1, EDGE, 1)
  assert.ok(shadow! > 0.02 && lit! < 0.98, `sun 1 spread: ${shadow}, ${lit}`)
  assert.deepEqual(two.row(EDGE - 1, EDGE, 0), [0, 1], 'sun 0 kept')
})

// Pixel 16 lit between a shadow 2 pixels left of it (occluder 10 away: a penumbra of 1, under the 1.25 to it) and one 6
// pixels right (occluder 30 away: 3, under the 3.75 to it): neither reaches it, and it keeps the light whole. Were their
// distances averaged regardless, their mean would spread a disk over the near shadow.
test('a shadowed pixel whose own penumbra cannot reach a pixel does not widen the pixel’s', () => {
  const both = penumbraOf({
    share: (x) => (x <= 14 || x >= 22 ? 0 : 1),
    distance: (x) => (x <= 14 ? 10 : x >= 22 ? 30 : -1),
  })
  assert.equal(both.row(16, 16)[0], 1)
})

test('a lit pixel near no shadowed one, and a share the projection never shadowed, are left as they are', () => {
  const lit = penumbraOf({ share: () => 1, distance: () => -1 }).row(10, 22)
  assert.ok(lit.every((v) => v === 1))
  // A shadow laid after the projection, with no occluder's distance: kept as it was laid.
  const laid = penumbraOf({ distance: () => -1 }).row(10, 22)
  assert.deepEqual(laid, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
})

/** The share of a disk of radius `r` an edge at the signed distance `d` of its centre leaves lit: the exact penumbra of a
 *  straight edge under a round sun. */
const litShare = (d: number, r: number) => {
  const u = Math.max(-1, Math.min(1, d / r))
  return 1 - (Math.acos(u) - u * Math.sqrt(1 - u * u)) / Math.PI
}

/** The point of pixel (x, y) on the plane of normal `n`, 10 from the eye at the image's centre. */
const planePoint = (n: Vec3, x: number, y: number): Vec3 => {
  const ray: Vec3 = [((x + 0.5) * 2) / SIZE - 1, 1 - ((y + 0.5) * 2) / SIZE, -1]
  const t = (-10 * n[2]) / dotVector3(n, ray)
  return [ray[0] * t, ray[1] * t, -t]
}

/** The mean error, in 255ths, of the pass against the exact penumbra a straight edge `radius` pixels of half width away casts
 *  on the plane of normal `normal`, 10 from the eye at the image's centre, under a sun toward `light`: over edges of several
 *  turns and places in the pixel, their filtered edge `ramp` pixels wide before the pass. */
function penumbraError(
  radius: number,
  ramp: number,
  normal: Vec3 = [0, 0, 1],
  light: Vec3 = normal,
) {
  const pixel = 20 / SIZE
  const half = radius * pixel
  const pointAt = (x: number, y: number) => planePoint(normal, x, y)
  const u = unit(cross(normal, [1, 0, 0]))
  const v = cross(normal, u)
  let sum = 0
  let count = 0
  for (const turn of [0, 0.3, 0.7, 1.2, 1.9, 2.6])
    for (const place of [0, 0.37, 0.7]) {
      const [c, s] = [Math.cos(turn), Math.sin(turn)]
      const edge: Vec3 = [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s]
      const side = unit(cross(light, edge))
      const from = dotVector3(side, pointAt(EDGE + place, 16))
      const across = (x: number, y: number) => dotVector3(side, pointAt(x, y)) - from
      const share = (x: number, y: number) =>
        Math.max(0, Math.min(1, across(x, y) / (ramp * pixel) + 0.5))
      const shares = penumbraOf({
        share,
        distance: (x, y) => (share(x, y) < 1 ? half / 0.1 : -1),
        wall: (x, y) => -pointAt(x, y)[2],
        normal,
        suns: [[...light, 0.1]],
      }).row(EDGE - 10, EDGE + 10)
      shares.forEach((lit, i) => {
        const d = across(EDGE - 10 + i, 16)
        if (Math.abs(d) >= half) return
        sum += Math.abs(lit - litShare(d, half))
        count++
      })
    }
  return (255 * sum) / count
}

// The disk was read a quarter of its radius short, its rim softened inward alone.
test('facing the eye and the sun, a straight edge’s penumbra is the exact one within 7.5 255ths on average', () => {
  for (const ramp of [1.5, 2]) {
    const errors = [4, 5, 6, 7, 8].map((radius) => penumbraError(radius, ramp))
    assert.ok(mean(errors) < 7.5, `edge ${ramp}: ${errors}`)
  }
})

// A ground seen from a person's height, under a low sun: the disk is a thin ellipse in the screen. Read over a circle, most
// of its taps fell off it and weighed nothing.
test('on a surface leaning from the eye and the sun, the taps lie on the disk’s own ellipse', () => {
  const errors: number[] = []
  // Leaning up, then along a diagonal of the screen, whose ellipse a mirrored axis would lay across.
  const leans: [Vec3, number[]][] = [
    [unit([0, 1, 1]), [0, 1, -1.8]],
    [unit([0, 1, 0.4]), [0, 1, -1.8]],
    [unit([0.7, 0.7, 0.5]), [0, 1]],
  ]
  for (const [normal, sides] of leans)
    for (const side of sides)
      errors.push(penumbraError(4, 1.5, normal, unit([normal[0] + side, normal[1], normal[2]])))
  assert.ok(mean(errors) < 11, `${errors}`)
})

// The filtered read's window: four texels of weights 1 − f, 1, 1, f over 3, their place in the pixel anywhere.
const filteredEdge = (d: number, texel: number) =>
  mean(
    Array.from({ length: 20 }, (_, k) => {
      const at = d + ((k + 0.5) / 20 - 0.5) * texel
      return Math.max(0, Math.min(1, at / (3 * texel) + 0.5))
    }),
  )

test('a narrow penumbra is as broad as the exact one: the spread the filtered read gave the edge is taken off, no more', () => {
  const ratios: number[] = []
  for (const radius of [1.5, 2])
    for (const texel of [1 / 3, 1 / 2, 2 / 3]) {
      let broad = 0
      let exact = 0
      for (const turn of [0, 0.3, 0.6, 0.9, 1.2, 1.8, 2.2, 2.7])
        for (const place of [0, 0.25, 0.5, 0.75]) {
          const across = (x: number, y: number) =>
            (x - 16 - place) * Math.cos(turn) + (y - 16) * Math.sin(turn)
          const share = (x: number, y: number) => filteredEdge(across(x, y), texel)
          const distance = (x: number, y: number) =>
            share(x, y) < 1 ? (radius * 20) / SIZE / 0.1 : -1
          broad += breadth(penumbraOf({ share, distance }).row(10, 23))
          exact += breadth(
            Array.from({ length: 14 }, (_, i) => litShare(across(10 + i, 16), radius)),
          )
        }
      ratios.push(broad / exact)
    }
  assert.ok(Math.abs(mean(ratios) - 1) < 0.05, `${ratios}`)
})

// The taps follow the ellipse of the disk in the screen, whose axes turn at once where it is nearly a circle, and whose moves
// carry a tap from a pixel to the next: neither may show, the shadow flickering as the light or the eye turns.
test('a light or a surface turned by a twentieth of a degree moves no share by more than two 255ths', () => {
  const pixel = 20 / SIZE
  const edge = (x: number, y: number) =>
    Math.max(0, Math.min(1, ((x - 16) * 0.88 + (y - 16) * 0.48) / 1.5 + 0.5))
  const distance = (x: number, y: number) => (edge(x, y) < 1 ? (4 * pixel) / 0.1 : -1)
  const worst = { step: 0, at: '' }
  const FACING: Vec3 = [0, 0, 1]
  for (const [normal, light] of [
    [FACING, FACING],
    [FACING, unit([0.5, 0.5, 1])],
    [unit([0.2, 0.2, 1]), unit([0.2, 0.2, 1])],
    [unit([0, 1, 0.4]), unit([0, 1, 0.4])],
  ] as const)
    for (const turned of ['light', 'surface'])
      for (const toward of [0, 0.8, 1.6, 2.4]) {
        let last: number[] | undefined
        for (let step = -10; step <= 10; step++) {
          const turn = (v: Vec3): Vec3 =>
            unit([
              v[0] + step * 0.0009 * Math.cos(toward),
              v[1] + step * 0.0009 * Math.sin(toward),
              v[2],
            ])
          const n = turned === 'surface' ? turn(normal) : normal
          const wall = (x: number, y: number) => -planePoint(n, x, y)[2]
          const suns: Sun[] = [[...(turned === 'light' ? turn(light) : light), 0.1]]
          const now = penumbraOf({ share: edge, distance, wall, normal: n, suns }).row(14, 18)
          now.forEach((v, i) => {
            const moved = 255 * Math.abs(v - (last?.[i] ?? v))
            if (moved > worst.step)
              Object.assign(worst, { step: moved, at: `${normal} ${light} ${turned} ${toward}` })
          })
          last = now
        }
      }
  assert.ok(worst.step < 2, `${worst.step} at ${worst.at}`)
})
