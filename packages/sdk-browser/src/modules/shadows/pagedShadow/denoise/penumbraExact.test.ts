// The penumbra a sun's disk spreads its shadow by (`penumbraWgsl.ts`) held to the exact share of the disk a straight edge leaves:
// its width, on every lean of the surface and at every size, and no step of it as the light turns or from a tile to the next.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unit, type Vec3 } from '../../../../../../math/src/vector/vectorTuple.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import {
  SIZE,
  EDGE,
  type Sun,
  penumbraOf,
  breadth,
  mean,
  litShare,
  planePoint,
  penumbraError,
  filteredEdge,
} from './penumbra.fixture.ts'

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

// The reach follows the tile (`pagedShadowPenumbraReach`, `dnPenumbraReach`): a penumbra wider than a tile is searched and filtered
// over its whole width, where a reach of a tile cut it.
test('a penumbra of up to three tiles of half width is the exact one within 8 255ths on average', () => {
  const size = 96
  for (const radius of [12, 16, 24]) {
    const errors: number[] = []
    for (const turn of [0, 0.6, 1.3])
      for (const place of [0, 0.4]) {
        const across = (x: number, y: number) =>
          (x - 48 - place) * Math.cos(turn) + (y - 48) * Math.sin(turn)
        const share = (x: number, y: number) => Math.max(0, Math.min(1, across(x, y) / 1.5 + 0.5))
        const distance = (x: number, y: number) =>
          share(x, y) < 1 ? (radius * 20) / size / 0.1 : -1
        const { at } = penumbraOf({ share, distance, size })
        for (let x = 48 - radius; x <= 48 + radius; x++)
          errors.push(255 * Math.abs(at(x, 48) - litShare(across(x, 48), radius)))
      }
    assert.ok(mean(errors) < 8, `${radius} pixels: ${mean(errors)}`)
  }
})

test('where the occluder nears along the edge, no share steps from a tile to the next', () => {
  // The half width falls from 20 pixels to 2 down the view; an even tile search would cut each row of tiles at its own reach.
  const size = 64
  const radius = (y: number) => 20 - (18 * y) / size
  const share = (x: number) => Math.max(0, Math.min(1, (x - 32) / 1.5 + 0.5))
  const distance = (x: number, y: number) => (share(x) < 1 ? (radius(y) * 20) / size / 0.1 : -1)
  const { at } = penumbraOf({ share, distance, size })
  const steps = { border: [] as number[], inside: [] as number[] }
  for (let y = 4; y < 60; y++)
    for (let x = 14; x < 50; x++) {
      const step = 255 * Math.abs(at(x, y + 1) - at(x, y))
      steps[(y + 1) % DENOISE_GROUP === 0 ? 'border' : 'inside'].push(step)
    }
  assert.ok(
    mean(steps.border) < 1.25 * mean(steps.inside),
    `${mean(steps.border)} at the tiles’ borders, ${mean(steps.inside)} inside them`,
  )
})
