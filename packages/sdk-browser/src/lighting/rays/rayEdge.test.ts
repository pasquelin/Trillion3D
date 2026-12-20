// A ray through the edge two triangles of a page share (`rqPage`, the shipped WGSL run as
// JavaScript) meets one of them: the test is watertight, the edge counted by both, so a ray through
// a quad's diagonal — a sprite's turned at an eighth — is never lost between its halves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dotVector3 as dot } from '../../../../math/src/vector/vector.ts'
import { subtract as sub } from '../../../../math/src/vector/vectorTuple.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { RAY_QUERY_WGSL } from './rayQueryWgsl.ts'
import { RECORD_DRAWABLE } from './rayRecords.ts'
import { madeReady } from './rayFrame.fixture.ts'
import {
  DIRECTION,
  HALVES,
  ORIGIN,
  QUAD,
} from '../../../../math/src/geometry/rayTriangle.fixture.ts'

type Hit = { distance: number; found: boolean }

test("a ray through the edge a page's two triangles share meets one of them", () => {
  const { rqPage } = shaderRun<{ rqPage(...args: unknown[]): Hit }>(RAY_QUERY_WGSL, ['rqPage'], {
    params: { recordWord: 0, liftUnits: 0 },
    query: [1, RECORD_DRAWABLE, 0, 6, 0],
    rqPlacements: [{ switches: 0 }],
    rqFacing: new Mat(new Array<number>(16).fill(0)),
    rqPlace: new Mat(new Array<number>(16).fill(0)),
    deformedOf: () => [0, 0],
    pageHeaderFor: () => ({}),
    pageTriangle: (_info: unknown, _h: unknown, tri: number) => tri,
    pageTrianglePositions: (_info: unknown, _h: unknown, tri: number) => HALVES[tri],
  })
  const none: Hit = { distance: 50, found: false }
  const hit = rqPage(madeReady(ORIGIN, DIRECTION), 0, 0, 0, 0, 0, none)
  assert.ok(hit.found, 'met on the diagonal')
  // Where the ray crosses the diagonal: its nearest approach to the diagonal's line.
  const edge = sub(QUAD[2]!, QUAD[0]!),
    gap = sub(ORIGIN, QUAD[0]!)
  const [b, d, e] = [dot(DIRECTION, edge), dot(DIRECTION, gap), dot(edge, gap)]
  const ee = dot(edge, edge)
  const crossing = (b * e - ee * d) / (ee - b * b)
  assert.ok(Math.abs(hit.distance - crossing) < 1e-9 * crossing, `${hit.distance} for ${crossing}`)
})
