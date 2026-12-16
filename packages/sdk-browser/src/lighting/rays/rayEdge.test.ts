// A ray through the edge two triangles of a page share (`rqPage`, the shipped WGSL run as
// JavaScript) meets one of them: the test is watertight, the edge counted by both, so a ray through
// a quad's diagonal — a sprite's turned at an eighth — is never lost between its halves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { RAY_QUERY_WGSL } from './rayQueryWgsl.ts'
import { RECORD_DRAWABLE } from './rayRecords.ts'

type Hit = { distance: number; found: boolean }

/** A quad of four corners off any plane, split on its diagonal from corner 0 to corner 2, and a
 *  ray from `origin` through a point of that diagonal along which the two triangles' own tests,
 *  taken apart, each round the point out of its triangle. */
const QUAD = [
  [-0.9091601329432615, -0.2543543773956385, 1.0659791115047312],
  [-0.08907293998127463, -1.0489022652846307, -0.9003726387863851],
  [-0.5629400827749353, -1.3339711983380704, -0.05393046795107903],
  [1.5906251462132786, 1.6368324065752478, -1.7577426898096422],
]
const ORIGIN = [0.09045789488146738, 0.32583927285197944, 11.380658823242717]
const DIRECTION = [-0.05992284453469947, -0.13591345839221222, -0.9889068634258429]

test("a ray through the edge a page's two triangles share meets one of them", () => {
  const triangles = [
    [QUAD[0], QUAD[1], QUAD[2]],
    [QUAD[0], QUAD[2], QUAD[3]],
  ]
  const { rqPage } = shaderRun<{ rqPage(...args: unknown[]): Hit }>(RAY_QUERY_WGSL, ['rqPage'], {
    params: { recordWord: 0, liftUnits: 0 },
    query: [1, RECORD_DRAWABLE, 0, 6, 0],
    rqPlacements: [{ switches: 0 }],
    rqFacing: new Mat(new Array<number>(16).fill(0)),
    rqPlace: new Mat(new Array<number>(16).fill(0)),
    rqDirection: DIRECTION,
    deformedOf: () => [0, 0],
    pageHeaderFor: () => ({}),
    pageTriangle: (_info: unknown, _h: unknown, tri: number) => tri,
    pageTrianglePositions: (_info: unknown, _h: unknown, tri: number) => triangles[tri],
  })
  const none: Hit = { distance: 50, found: false }
  const hit = rqPage(ORIGIN, DIRECTION, 0, 0, 0, 0, 0, none)
  assert.ok(hit.found, 'met on the diagonal')
  // Where the ray crosses the diagonal: its nearest approach to the diagonal's line.
  const sub = (p: number[], q: number[]) => p.map((x, k) => x - q[k]!)
  const dot = (p: number[], q: number[]) => p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!
  const edge = sub(QUAD[2]!, QUAD[0]!),
    gap = sub(ORIGIN, QUAD[0]!)
  const [b, d, e] = [dot(DIRECTION, edge), dot(DIRECTION, gap), dot(edge, gap)]
  const ee = dot(edge, edge)
  const crossing = (b * e - ee * d) / (ee - b * b)
  assert.ok(Math.abs(hit.distance - crossing) < 1e-9 * crossing, `${hit.distance} for ${crossing}`)
})
