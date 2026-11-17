// The view's cloud march (`cloudMarch`) as shipped, run in JavaScript (`shaderRun`) or read as
// text: the order it reads a point in — its probe, the material's conservative density, before the
// rest of the material, the probe of the step after read before its own material — and the probe a
// step over empty air lands on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { cloudTraceProgram } from './traceWgsl.ts'
import { KEY, functionText } from './trace.fixture.ts'

test('the view march probes a point, skips it where its density bound is zero, and reads the rest after', () => {
  const march = functionText(cloudTraceProgram(KEY), 'cloudMarch')
  const at = (word: string) => march.indexOf(word)
  assert.ok(at('cloudProbeAhead(') > 0 && at('cloudProbeDense(') > at('cloudProbeAhead('))
  assert.ok(at('cloudPointOf(') > at('cloudProbeDense('), 'the material after the density bound')
  assert.ok(at('cloudPointOf(') > at('probe.norm<=0.0'), 'and after the altitude test')
  assert.ok(!march.includes('cloudPointAt('), 'no read of the whole material at a point')
})

/** The view march (`cloudMarch`) of a ray of four samples along x, a sample 1000 cm long from 500 cm
 *  on, over stubs that log what is read and the footprint it is read at: `dense` the samples whose
 *  density bound is above 0, `onEmpty` the samples a step over empty air skips past its own, each
 *  sample letting through `kept` of the light. */
function marchRun(dense: (t: number) => boolean, onEmpty: number, kept: number) {
  const log: (string | number)[][] = []
  let footprint = NaN
  const { cloudMarch } = shaderRun<{
    cloudMarch: (r: object, closestCm: number, p: number[]) => { seen: { transmittance: number[] } }
  }>(cloudTraceProgram(KEY), ['cloudMarch'], {
    cloudTrace: {
      counts: [2, 1000, onEmpty + 1, 1],
      samples: [4, 0, 0, 1],
      options: [0, 1, 0, 0],
      mapping: [0, 1, 0, 0],
      sizes: [0, 0, 0, 0],
      layer: [0, 0, 0, 0.005],
    },
    cloudOctaves: () => ({}),
    cloudLights: () => ({}),
    cloudNdc: (p: number[]) => p,
    cloudViewRay: () => ({ origin: [0, 0, 0], dir: [1, 0, 0] }),
    blueNoiseScalar: () => 0.5,
    cloudFootprint: (t: number) => void (footprint = t),
    cloudProbeAt: (rel: number[]) => (
      log.push(['probe', rel[0], footprint]),
      { at: rel[0], norm: 0.5 }
    ),
    cloudProbeDense: (probe: { at: number }) => dense(probe.at),
    cloudPointOf: (probe: { at: number }, rel: number[]) => (
      log.push(['point', rel[0], probe.at]),
      { spot: {}, norm: 0.5 }
    ),
    cloudSampleStep: (rel: number[], ...rest: unknown[]) => {
      log.push(['step', rel[0], footprint])
      const march = rest[7] as { get(): { seen: { transmittance: number[] } } }
      const { seen } = march.get()
      seen.transmittance = seen.transmittance.map((v) => v * kept)
    },
  })
  const ray = {
    origin: [0, 0, 0],
    dir: [1, 0, 0],
    tMin: 0,
    tMax: 4000,
    tTop: [0, 0],
    tBottom: [0, 0],
  }
  const marched = cloudMarch(ray, 1e9, [3, 4])
  return { log, through: marched.seen.transmittance[0] }
}

test('the view march reads the probe of the step after it before its own material, each probe at its own footprint', () => {
  const { log, through } = marchRun(() => true, 0, 0.5)
  assert.deepEqual(log, [
    ['probe', 500, 500],
    ['probe', 1500, 1500],
    ['point', 500, 500],
    ['step', 500, 500],
    ['probe', 2500, 2500],
    ['point', 1500, 1500],
    ['step', 1500, 1500],
    ['probe', 3500, 3500],
    ['point', 2500, 2500],
    ['step', 2500, 2500],
    ['probe', 4500, 4500],
    ['point', 3500, 3500],
    ['step', 3500, 3500],
  ])
  assert.equal(through, 0.5 ** 4, 'the four samples, each once')
  // A ray that turns opaque at its first sample ends there: the probe read ahead is the one more read.
  const opaque = marchRun(() => true, 0, 0.001)
  assert.deepEqual(
    opaque.log.filter(([kind]) => kind !== 'probe'),
    [
      ['point', 500, 500],
      ['step', 500, 500],
    ],
  )
  assert.equal(opaque.log.filter(([kind]) => kind === 'probe').length, 2)
})

test('a step over empty air longer than one sample reads the probe of the sample it lands on', () => {
  // The first sample is empty and the step over it is three samples: the march lands on the fourth.
  const { log, through } = marchRun((t) => t !== 500, 2, 0.5)
  assert.deepEqual(
    log.filter(([kind]) => kind !== 'probe'),
    [
      ['point', 3500, 3500],
      ['step', 3500, 3500],
    ],
  )
  assert.deepEqual(
    log.find(([kind, t]) => kind === 'probe' && t === 3500),
    ['probe', 3500, 3500],
  )
  assert.equal(through, 0.5, 'one sample taken')
})
