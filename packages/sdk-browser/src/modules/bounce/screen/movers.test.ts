// The screen probes' rays traced through the movers' clusters past their reach (`moversWgsl.ts`, `traceTracedWgsl.ts`), over the movers'
// list every reader shares (`../../movers/`), the shipped WGSL run in JavaScript: a ray that crosses a cluster past its end is traced on to
// where it leaves it, within the furthest a ray looks; where the movers were not listed this image, a ray ends where it did.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { MISS } from '../../../lighting/rays/sceneTrace/sceneTraceHit.fixture.ts'
import { moverListOf } from '../../../lighting/movers/moverList.fixture.ts'
import { SCREEN_PROBE_FLAGS } from '../../../lighting/bounce/screen/screenProbeLayout.ts'
import { TRACE_TRACED_BINDINGS, traceTracedShader } from './traceTracedWgsl.ts'

const PROGRAM = traceTracedShader(8, [4, 4], false)

test('the scene stage reads the movers’ list as a uniform of its own', () => {
  assert.match(
    PROGRAM,
    new RegExp(
      `@group\\(0\\) @binding\\(${TRACE_TRACED_BINDINGS.at.movers}\\) var<uniform> moverList:MoverList;`,
    ),
  )
})

/** Two clusters: one spanning x 0..3, a far one x 100..102, both y 0..1, z 0..4. */
const LIST = moverListOf([
  { low: [0, 0, 0], high: [3, 1, 4] },
  { low: [100, 0, 0], high: [102, 1, 2] },
])

/** Where a ray from `origin` along +x, traced to `end`, is to be traced to over `LIST`, the furthest a ray looks `most`, where the movers were
 *  listed this image (`listed`) or not. The eye at the world's origin. */
function reachOf(origin: number[], end: number, most = 50, listed = true) {
  return shaderRun<{ spMoversReach(o: number[], d: number[], end: number): number }>(
    PROGRAM,
    ['spMoversReach'],
    {
      sp: {
        mode: [0, 0, listed ? SCREEN_PROBE_FLAGS.movers : 0, 0],
        spatial: [0, 0, 0, most],
      },
      stParams: { eyeXY: [0, 0, 0, 0], eyeZ: [0, 0] },
      moverList: LIST,
    },
  ).spMoversReach(origin, [1, 0, 0], end)
}

test('a ray that crosses a cluster past its end is traced on to where it leaves the cluster’s box, no further than the furthest a ray looks', () => {
  const at = [-10, 0.5, 1.5]
  assert.equal(reachOf(at, 5), 13, 'through the first cluster, the far one past the furthest look')
  assert.equal(reachOf(at, 5, 200), 112, 'through both')
  assert.equal(reachOf(at, 5, 111), 111, 'held to the furthest a ray looks')
  assert.equal(reachOf(at, 20), 20, 'a cluster the ray leaves before its end changes nothing')
  assert.equal(reachOf([-10, 5.5, 1.5], 5), 5, 'a ray that crosses none ends where it did')
})

test('where the movers were not listed this image the list is not read: a ray ends where it did, whatever it holds', () => {
  assert.equal(reachOf([-10, 0.5, 1.5], 5, 200, false), 5)
})

/** The end and the start the traced ray asks the trace of, the movers' reach standing in as `reach` past the ray's: none asked where it traces none. */
function tracedRay(missed: number, past: number) {
  let asked: number[] | undefined
  const { spTracedRay } = shaderRun<{
    spTracedRay(
      probe: object,
      d: number[],
      missed: number,
      reach: number,
      side: number,
    ): { distance: number; hit: boolean }
  }>(PROGRAM, ['spTracedRay'], {
    sp: { traced: [0.125, 0, 0, 0.25], tracedHit: [0, 0, 0, 0] },
    view: { display: [0, 0, 0, 0] },
    spMoversReach: (_origin: number[], _d: number[], end: number) => end + past,
    stTraceAvoiding: (_o: number[], _d: number[], tMin: number, tMax: number) => (
      (asked = [tMin, tMax]),
      MISS
    ),
    stComplete: true,
  })
  const probe = { P: [0, 0, 0], N: [0, 1, 0], hair: false, foliage: false }
  const ray = spTracedRay(probe, [1, 0, 0], missed, 3.5, 8)
  return { asked, end: ray.distance, hit: ray.hit }
}

test('the screen probes’ ray is traced to the movers’ reach past its own, a ray the screen lost past its reach included; a still world’s to its reach', () => {
  assert.deepEqual(tracedRay(0.5, 0), { asked: [0.25, 3.5], end: 3.5, hit: false })
  assert.deepEqual(tracedRay(0.5, 4), { asked: [0.25, 7.5], end: 7.5, hit: false })
  assert.deepEqual(
    tracedRay(5, 0),
    { asked: undefined, end: 3.5, hit: false },
    'past its reach: the cache answers',
  )
  assert.deepEqual(
    tracedRay(5, 4),
    { asked: [4.75, 7.5], end: 7.5, hit: false },
    'a mover past it: traced',
  )
})
