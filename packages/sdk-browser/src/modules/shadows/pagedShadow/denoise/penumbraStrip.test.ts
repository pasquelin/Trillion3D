// The strip along a sun's light the marks list its penumbra's tiles in (`dnPenumbraSize`, `writePenumbraSuns`), against the disk's own
// projection in the screen: low suns, wide views, and a light whose direction lies in the view.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DENOISE_GROUP,
  DENOISE_PARAM_WORDS,
} from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { SHADOW_MAP_DEFAULTS_FOR_TEST } from './denoise.fixture.ts'
import { writeDenoiseParams } from './denoisePass.ts'
import { PENUMBRA_REACH, PENUMBRA_REACH_STEPS } from './denoiseWgsl.ts'
import { firstWord, penumbraFlags, sizeOf } from './penumbraTiles.fixture.ts'

test('a sun low over the ground lists the tiles its long penumbra lies in along its light, none beside it', () => {
  // 20 x 20 tiles, one of a penumbra of 30 pixels along the light and 3 across it, the light along the rows of the screen.
  const [across, at] = [20, 10 * 20 + 10]
  const words = Array.from({ length: across * across }, (_, i) =>
    i === at ? [firstWord(1, [sizeOf(3)]), 30 * PENUMBRA_REACH_STEPS] : [1, 0],
  )
  const listed = (suns?: number[][]) =>
    penumbraFlags(words, { rect: [0, 0, across * 8, across * 8], suns }).flatMap((flag, i) =>
      flag ? [[(i % across) - 10, Math.floor(i / across) - 10]] : [],
    )
  const none = [0, 0, 0, 0]
  const along = listed([[1, 0, 0, 0], none, none, none])
  assert.deepEqual(
    along.filter(([, y]) => y === 0).map(([x]) => x),
    [-4, -3, -2, -1, 0, 1, 2, 3, 4],
  )
  assert.ok(
    along.every(([, y]) => Math.abs(y!) <= 1),
    `${along}`,
  )
  assert.ok(listed().length > 2 * along.length, 'a disk of no direction, all about')
})

test('the suns’ directions the marks read are those their shadows run along in the screen', () => {
  const [width, height] = [320, 180]
  // The eye turned a quarter about, at a field of its own each way.
  const view = {
    ...SHADOW_MAP_DEFAULTS_FOR_TEST.view,
    ...{ width, height },
    view: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1],
    projection: [1.2, 0, 0, 0, 0, 2.1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0],
  }
  const direction = [0.3, -0.5, 0.81]
  const into = new Float32Array(DENOISE_PARAM_WORDS)
  writeDenoiseParams(into, view, [0, 0, width, height], 1, 0, 1, [
    { direction: [0, 1, 0] },
    { direction },
  ])
  const times = (m: number[], v: number[]) =>
    [0, 1, 2, 3].map((r) => v.reduce((sum, c, i) => sum + c * m[4 * i + r]!, 0))
  const pixel = (p: number[]) => {
    const [x, y, , w] = times(view.projection, times(view.view, [...p, 1]))
    return [(x! / w! / 2 + 0.5) * width, (0.5 - y! / w! / 2) * height]
  }
  const from = [-8, 0.7, 1.4]
  const [a, b] = [pixel(from), pixel(from.map((c, i) => c + 1e-4 * direction[i]!))]
  const moved = [b[0]! - a[0]!, b[1]! - a[1]!]
  const [x, y, z] = into.subarray(36, 39)
  const said = [x! - a[0]! * z!, y! - a[1]! * z!]
  const cross =
    (moved[0]! * said[1]! - moved[1]! * said[0]!) / Math.hypot(...moved) / Math.hypot(...said)
  assert.ok(Math.abs(cross) < 1e-3, `${said} for ${moved}`)
})

/** A view of 320 x 180 pixels, `fov` degrees high, the eye at the origin down -z: its marks' parameters under one sun of `direction`,
 *  and the pixel of a point. */
function viewOf(fov: number, direction: number[], [right, up] = [0, 0]) {
  const [width, height] = [320, 180]
  const p = 1 / Math.tan((fov * Math.PI) / 360)
  const view = {
    ...SHADOW_MAP_DEFAULTS_FOR_TEST.view,
    ...{ width, height },
    view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    projection: [(p * height) / width, 0, 0, 0, 0, p, 0, 0, right!, up!, 0, -1, 0, 0, 0.1, 0],
  }
  const into = new Float32Array(DENOISE_PARAM_WORDS)
  writeDenoiseParams(into, view, [0, 0, width, height], 1, 0, 1, [{ direction }])
  const four = (at: number) => [...into.subarray(at, at + 4)]
  const dn = {
    ...{
      rect: [0, 0, width, height],
      depthMap: four(4),
      scale: four(8),
      row0: four(12),
      row1: four(16),
    },
    suns: [32, 36, 40, 44].map(four),
  }
  const scale = (p * height) / 2
  // Where the lens' axis meets the image.
  const centre = [(width / 2) * (1 - right!), (height / 2) * (1 + up!)]
  const pixel = ([x, y, z]: number[]) => [
    centre[0]! - (scale * x!) / z!,
    centre[1]! + (scale * y!) / z!,
  ]
  const point = (x: number, y: number) => [(x - centre[0]!) / scale, (centre[1]! - y) / scale, -1]
  return { width, height, dn, scale, pixel, point }
}

/** The half width across the light, in the screen, of the disk of a radius of one pixel at the view's centre, about the point `at`,
 *  and the light's direction there. */
function stripAt(view: ReturnType<typeof viewOf>, at: number[], l: number[]) {
  const from = view.pixel(at)
  const moved = (e: number[]) =>
    view.pixel(at.map((c, i) => c + 1e-5 * e[i]!)).map((c, i) => (c - from[i]!) / 1e-5)
  const way = moved(l)
  const far = Math.hypot(...way)
  const across = [-way[1]! / far, way[0]! / far]
  const helper = Math.abs(l[0]!) < 0.7 ? [1, 0, 0] : [0, 1, 0]
  const cross = (a: number[], b: number[]) =>
    [0, 1, 2].map((i) => a[(i + 1) % 3]! * b[(i + 2) % 3]! - a[(i + 2) % 3]! * b[(i + 1) % 3]!)
  const long = cross(l, helper)
  const u = long.map((c) => c / Math.hypot(...long))
  const v = cross(l, u)
  const spread = [u, v].map((e) => {
    const [x, y] = moved(e)
    return x! * across[0]! + y! * across[1]!
  })
  return { across, half: Math.hypot(...spread) / view.scale }
}

test('at the sides of a wide view the tiles a penumbra lies in are listed as wide as the lens draws it there', () => {
  // A tile whose penumbra covers `facing` pixels facing the eye, 32 along the light.
  const unit = (v: number[]) => v.map((c) => c / Math.hypot(...v))
  let widest = 0
  for (const [fov, off, facing] of [
    [30, [0, 0], 14],
    [60, [0, 0], 14],
    [75, [0, 0], 14],
    // A lens off the image's centre, as a part of a wider image or an eye of a headset has.
    [60, [-1, 0.4], 10],
    [60, [1, -0.4], 10],
  ] as const)
    for (const direction of [
      [0, 1, 0],
      [0.02, 0.6, 0.8],
      [1, 0.05, 0.1],
      [0.5, 0.5, 0.7],
      // Toward a sun in view: its shadows spread from a point of the screen.
      [0.75, 0.3, -1],
    ].map(unit)) {
      const view = viewOf(fov, direction, [...off])
      const across = view.width / DENOISE_GROUP
      const down = Math.ceil(view.height / DENOISE_GROUP)
      for (const [ex, ey] of [
        [36, 11],
        [35, 3],
        [20, 11],
        [4, 19],
      ] as const) {
        const words = Array.from({ length: across * down }, (_, i) =>
          i === ey * across + ex
            ? [firstWord(1, [sizeOf(facing)]), PENUMBRA_REACH * PENUMBRA_REACH_STEPS]
            : [1, 0],
        )
        const flags = penumbraFlags(words, view.dn)
        const centre = [ex, ey].map((t) => t * DENOISE_GROUP + 4)
        const strip = stripAt(view, view.point(centre[0]!, centre[1]!), direction)
        const half = facing * strip.half
        widest = Math.max(widest, strip.half)
        for (let y = 0; y < view.height; y++)
          for (let x = 0; x < view.width; x++) {
            const [dx, dy] = [x + 0.5 - centre[0]!, y + 0.5 - centre[1]!]
            if (Math.hypot(dx, dy) > PENUMBRA_REACH - 1) continue
            if (Math.abs(dx * strip.across[0]! + dy * strip.across[1]!) > half) continue
            const tile = Math.floor(y / DENOISE_GROUP) * across + Math.floor(x / DENOISE_GROUP)
            assert.ok(
              flags[tile],
              `${fov} degrees off by ${off}, ${direction}, tile ${ex} ${ey}: ${dx} ${dy}`,
            )
          }
      }
    }
  assert.ok(widest > 1.45, `${widest}`)
})
