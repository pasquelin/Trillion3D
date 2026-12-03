// Where a curved mirror's hit's history is read and how many images that read holds (`temporalCurvedRead`), and what the mirror's
// neighbours tell of it (`temporalBendAlong`, `temporalMirrorOf`), run in JavaScript by `shaderRun` under a perspective: each axis of
// the screen read where the image of its own power stood — the flat image at none, the mirror's point as it grows, past it toward the eye
// where a concave mirror's image is real —, the count bound by the place the incidence leaves unknown alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import {
  clipOf,
  lastViewAt,
  viewProjectionAt,
} from '../../lighting/reflections/lastView.fixture.ts'

type Curved = { past: number[]; valid: boolean; images: number }
type Mirror = { bend: number[]; normal: number[] }

/** The last image's drawn size: 1920 × 960, a pixel 1 / 831 radian across. */
const SIZE = [1920, 960]
const LAST = viewProjectionAt([0, 0, 0])
const along = (a: number[], b: number[], t: number) => a.map((x, k) => x + t * b[k]!)
const minus = (a: number[], b: number[]) => a.map((x, k) => x - b[k]!)
const unit = (a: number[]) => a.map((x) => x / Math.hypot(...a))

const read = (camera: number[], image: number[], bend: number[], facing: number) =>
  shaderRun<{ temporalCurvedRead: (...args: unknown[]) => Curved }>(
    wgslModule(REFLECTION_TEMPORAL_WGSL),
    ['temporalCurvedRead'],
    {
      reflectionView: { jitter: [0, 0, 0, 0], radiance: [...SIZE, 0, 0], ...lastViewAt([0, 0, 0]) },
    },
  ).temporalCurvedRead(camera, image, bend, facing)

/** A mirror's point 8 m down the last view, seen now from an eye 23 mm right of the last one (a walking image at 60 Hz), its hit 30 m
 *  on: the flat image across its plane, and both clip positions through the last view. */
const P = [0.3, -0.2, -8]
const V = unit(minus([0.023, 0, 0], P))
const F = along(P, V, -30)
const camera = clipOf(LAST, P)
const image = clipOf(LAST, F)
/** The device position of the image a mirror of power `g` shows: 1 / (1 + g) of the way from the point to the flat image. */
const deviceOf = (g: number) => {
  const c = clipOf(LAST, along(P, minus(F, P), 1 / (1 + g)))
  return [c[0]! / c[3]!, c[1]! / c[3]!]
}
const near = (a: number, b: number, what: string, tolerance = 1e-9) =>
  assert.ok(Math.abs(a - b) < tolerance, `${what}: ${a} against ${b}`)

test('a flat mirror is read at its flat image, bit for bit, its count unbound; a curved one at the image of its own power along each axis', () => {
  const flat = read(camera, image, [0, 0], 0.342)
  assert.deepEqual(flat.past, [image[0]! / image[3]!, image[1]! / image[3]!])
  assert.equal(flat.valid, true)
  assert.ok(flat.images > 1e20, `${flat.images}`)
  // A door of a 2 m radius along x (g = 2 · 30 / 2), flat along y: x where the image 30 / 31 m behind it stood, y the flat image's.
  const door = read(camera, image, [30, 0], 1)
  near(door.past[0]!, deviceOf(30)[0]!, 'x at the curved image')
  near(door.past[1]!, deviceOf(0)[1]!, 'y at the flat one')
  // Seen square on, the incidence leaves nothing unknown: unbound.
  assert.ok(door.images > 1e20)
  // A bump of a normal map, g = 400 along both: the mirror's own point, nearly — its glint moves with its surface.
  const bump = read(camera, image, [400, 400], 1)
  const point = [camera[0]! / camera[3]!, camera[1]! / camera[3]!]
  assert.ok(Math.hypot(bump.past[0]! - point[0]!, bump.past[1]! - point[1]!) < 2 / SIZE[0]!)
  // Concave mirrors past their focus: a real image a tenth of the hit before the mirror (g = −11), and one half the hit before it,
  // behind the eye (g = −3), each read where the eye saw it, the line through it.
  for (const g of [-11, -3]) {
    const concave = read(camera, image, [g, g], 1)
    near(concave.past[0]!, deviceOf(g)[0]!, `${g} x`)
    near(concave.past[1]!, deviceOf(g)[1]!, `${g} y`)
    assert.equal(concave.valid, true)
  }
  // An image on the last eye's plane (a point 8 m down the view, its flat image 32 m, g = −4 along x): at no point of the screen.
  assert.equal(read([0.1, 0, 1, 8], [0.2, 0, 1, 32], [-4, 0], 1).valid, false)
})

test('a curved mirror’s read holds the images that keep it within half a pixel of the image the incidence leaves unknown: a door at 70° 2.3, a sphere seen square on unbound', () => {
  // The door at 70°: along x its true power lies between 30 · cos 70° and 30 / cos 70°; the farther end's place, in pixels.
  const c = Math.cos((70 * Math.PI) / 180)
  const pixels = (g: number) => ((deviceOf(g)[0]! - deviceOf(30)[0]!) * SIZE[0]!) / 2
  const e = Math.max(Math.abs(pixels(30 * c)), Math.abs(pixels(30 / c)))
  const door = read(camera, image, [30, 0], c)
  near(door.images, 1 + 0.5 / e, 'the door', 1e-6)
  assert.ok(door.images > 2 && door.images < 2.6, `${door.images}`)
  // A gentle panel, g = 1 at 70°: the tangential end, 1 / cos 70°, the farther.
  const gentle = (g: number) => ((deviceOf(g)[0]! - deviceOf(1)[0]!) * SIZE[0]!) / 2
  const far = Math.max(Math.abs(gentle(c)), Math.abs(gentle(1 / c)))
  assert.ok(Math.abs(gentle(1 / c)) > Math.abs(gentle(c)))
  near(read(camera, image, [1, 0], c).images, 1 + 0.5 / far, 'the gentle panel', 1e-6)
  // A chrome ball of 0.3 m (g = 2 · 30 / 0.3) at 60°: its image near its centre, the error a tenth of a pixel, 5 images and more.
  const ball = read(camera, image, [200, 200], 0.5)
  assert.ok(ball.images > 5, `${ball.images}`)
  // A concave mirror whose true power, between −2 · 0.3 and −2 / 0.3, may put its image on the last eye's plane (at −38 / 8): its
  // place anywhere, one image.
  assert.equal(read(camera, image, [-2, -2], 0.3).images, 1)
})

/** The mirror's neighbours as the tests write them: its point `P0` at the pixel (32, 16) seen from `V0`, and, for each neighbour,
 *  its point and its lobe's normal (`side`), the base normal `base` beside it. */
function mirrorOf(
  side: (at: number[]) => { point: number[]; normal: number[] },
  hit = 20,
  base?: number[],
) {
  const centre = side([32, 16])
  return shaderRun<{
    temporalBendAlong: (...args: unknown[]) => number[]
    temporalMirrorOf: (...args: unknown[]) => Mirror
  }>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalBendAlong', 'temporalMirrorOf'], {
    view: { viewport: [64, 32, 0, 0] },
    surfacePointAt: (_: number, at: number[]) => side(at).point,
    surfaceFlagsAt: () => 0,
    surfaceTopRawAt: (at: number[]) => [...side(at).normal, 0],
    surfaceNormalAt: () => [...(base ?? centre.normal), 0],
  }).temporalMirrorOf([32, 16], centre.point, centre.normal, [0, 0, 1], hit)
}

test('a mirror’s power along each axis is 2 · its curvature · the hit, its lobe’s normal against its neighbours’ lobes’ — the coat’s with the coat’s —, the side nearer flat', () => {
  // A sphere of 2 m under the pixel, its neighbours 1 cm apart along x and y: 2 · 20 / 2 along each.
  const sphere = (at: number[]) => {
    const n = unit([(at[0]! - 32) * 0.005, (at[1]! - 16) * 0.005, 1])
    return { point: n.map((v) => 2 * v), normal: n }
  }
  const round = mirrorOf(sphere)
  near(round.bend[0]!, 20, 'x', 1e-6)
  near(round.bend[1]!, 20, 'y', 1e-6)
  // Flat to the left, curved to the right: the left, flat.
  const half = (at: number[]) =>
    at[0]! < 32 ? { point: [(at[0]! - 32) * 0.01, 0, 2], normal: [0, 0, 1] } : sphere(at)
  near(mirrorOf(half).bend[0]!, 0, 'the side nearer flat')
  // A coated flat panel whose base normal lies 3e-4 rad off its coat's: its coats agree, flat, though the base would read a power.
  const coated = (at: number[]) => ({
    point: [(at[0]! - 32) * 0.01, (at[1]! - 16) * 0.01, 2],
    normal: [0, 0, 1],
  })
  assert.deepEqual(mirrorOf(coated, 20, unit([3e-4, 0, 1])).bend.map(Math.abs), [0, 0])
})

test('the plane a mirror’s hit’s texels are held to is its geometry’s, the neighbours’ points’, whatever its normal map turns', () => {
  // A floor's points, its lobe's normal 10° off by a ripple: the plane's normal is the floor's.
  const tilt = unit([Math.sin(0.17), 0, Math.cos(0.17)])
  const rippled = (at: number[]) => ({
    point: [(at[0]! - 32) * 0.01, (at[1]! - 16) * 0.01, 2],
    normal: tilt,
  })
  const { normal } = mirrorOf(rippled)
  normal.forEach((v, k) => near(v, [0, 0, 1][k]!, 'the floor’s normal'))
})
