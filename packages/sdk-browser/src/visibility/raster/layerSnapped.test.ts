// The units a row of a coplanar layer is raised by (`visLayerKey`, `pixelWgsl.ts`), run as shipped: two
// faces of one plane, each drawn from corners snapped to the subpixel grid, at every pixel either covers
// — at slopes up to a view grazing the plane, the grid's offset drawn anew for each pair as the
// camera's jitter moves it —, the face of the layer above keeps the pixel. Defect it catches: a lift
// of fixed units, which the depth two snapped faces disagree by outgrows as the plane turns away.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { VIS_KEY_WGSL } from './pixelWgsl.ts'
import { SUBPIXEL_SAMPLES } from './contract.ts'
import { DEPTH_LAYER_BIAS_UNITS } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { xorshiftRandom } from '../../../../math/src/sequence/random.ts'

type Units = {
  visKey(depth: number, bias: number): number
  visLayerKey(depth: number, bias: number, slope: number): number
}
const run = shaderRun<Units>(VIS_KEY_WGSL, ['visKey', 'visLayerKey'], {})

type Point = readonly [number, number]
/** A point on the subpixel grid, a jitter of `shift` (in steps) moving the grid. */
const snapped = ([x, y]: Point, shift: Point): Point => [
  (Math.round(x * SUBPIXEL_SAMPLES + shift[0]) - shift[0]) / SUBPIXEL_SAMPLES,
  (Math.round(y * SUBPIXEL_SAMPLES + shift[1]) - shift[1]) / SUBPIXEL_SAMPLES,
]

/** The depth at `p` of a triangle whose corners stand at `at`, each holding depth `z`, and the depth's
 *  change a pixel across and a pixel down together (`triDepthSlope`). */
function face(at: readonly Point[], z: readonly number[], p: Point) {
  const [a, b, c] = at
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
  const zx = ((z[1] - z[0]) * (c[1] - a[1]) - (z[2] - z[0]) * (b[1] - a[1])) / area
  const zy = ((z[2] - z[0]) * (b[0] - a[0]) - (z[1] - z[0]) * (c[0] - a[0])) / area
  return {
    depth: Math.fround(z[0] + zx * (p[0] - a[0]) + zy * (p[1] - a[1])),
    slope: Math.max(Math.abs(zx), Math.abs(zy)),
  }
}

test('the face of the layer above keeps every pixel two snapped faces of one plane cover, up to a grazing view', () => {
  const random = xorshiftRandom(0x1679)
  let lost = 0,
    lostFixed = 0
  for (let pair = 0; pair < 4000; pair++) {
    // A plane of reversed depth: a few metres away, turned away from the camera up to grazing it.
    const z0 = 0.005 + 0.05 * random(),
      turn = Math.pow(10, -7 + 3.5 * random()),
      angle = 2 * Math.PI * random()
    const plane = ([x, y]: Point) => z0 + turn * (Math.cos(angle) * x + Math.sin(angle) * y)
    const shift: Point = [random(), random()]
    const corners = () =>
      Array.from({ length: 3 }, (_, k): Point => {
        const a = (2 * Math.PI * (k + random() * 0.5)) / 3
        return [60 * Math.cos(a) + 100, 60 * Math.sin(a) + 100]
      })
    const [lower, upper] = [corners(), corners()].map((at) => ({
      at: at.map((p) => snapped(p, shift)),
      z: at.map((p) => Math.fround(plane(p))),
    }))
    const pixel: Point = [90.5 + Math.floor(20 * random()), 90.5 + Math.floor(20 * random())]
    const under = face(lower.at, lower.z, pixel),
      over = face(upper.at, upper.z, pixel)
    const below = run.visKey(under.depth, 0)
    if (run.visLayerKey(over.depth, DEPTH_LAYER_BIAS_UNITS, over.slope) <= below) lost++
    if (run.visKey(over.depth, DEPTH_LAYER_BIAS_UNITS) <= below) lostFixed++
  }
  assert.ok(lostFixed > 0, 'a fixed lift loses pixels at a grazing view: the pairs reach it')
  assert.equal(lost, 0, 'pixels the layer above lost')
  // Nothing on layer 0: its key is the plane's.
  assert.equal(run.visLayerKey(0.25, 0, 1), run.visKey(0.25, 0))
})
