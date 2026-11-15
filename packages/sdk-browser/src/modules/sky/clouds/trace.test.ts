// The view's cloud trace programs as shipped, run in JavaScript (`shaderRun`) or read as text: the
// order a march reads a point in (the material's conservative density before the rest of the
// material), and the cloud's own shade read from the clouds' shadow maps where the material does
// not march it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { CLOUD_SHADOW_TRACE_PROGRAM } from './shadowWgsl.ts'
import { cloudTraceProgram } from './traceWgsl.ts'
import {
  cloudTraceExtraLayoutEntries,
  cloudTraceHasExtra,
  cloudTraceKeyText,
  type CloudTraceKey,
} from './traceExtraLayout.ts'
import { KEY } from './trace.fixture.ts'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'

const FROM_MAP: CloudTraceKey = { ...KEY, volumeShadowMap: true }

/** The probe and the material of a world where a medium (an extinction of 1) fills the points past
 *  `from` centimetres along x, and the number of full material reads asked of it. */
function counted(from: number) {
  const reads = { probes: 0, points: 0 }
  return {
    reads,
    stubs: {
      cloudProbeAt: (at: number[]) => (reads.probes++, { at, norm: 0.5 }),
      cloudProbeDense: (probe: { at: number[] }) => probe.at[0] >= from,
      cloudPointOf: () => (reads.points++, { spot: { extinction: [1, 1, 1] }, norm: 0.5 }),
    },
  }
}

/** The march of a shadow ray (`cloudShadow`) of two samples, at 125 and at 625 centimetres along x,
 *  over a material whose density bound is above 0 from `from` on. */
function shadowRun(from: number) {
  const world = counted(from)
  const { cloudShadow } = shaderRun<{
    cloudShadow: (rel: number[], toward: number[], o: object) => number[]
  }>(cloudTraceProgram(KEY), ['cloudShadow'], {
    cloudTrace: { samples: [0, 0, 1000, 0] },
    cloudShadowEach: 0.5,
    ...world.stubs,
  })
  const through = cloudShadow([0, 0, 0], [1, 0, 0], {
    count: 1,
    extinction: [1, 1, 1],
  })
  return { reads: world.reads, through }
}

test('a shadow ray reads the material of the samples whose density bound is above 0 alone', () => {
  const empty = shadowRun(10000)
  assert.deepEqual(empty.reads, { probes: 2, points: 0 }, 'empty air: two probes, no material')
  assert.deepEqual(empty.through, [1, 1, 1])
  const partly = shadowRun(300)
  assert.deepEqual(partly.reads, { probes: 2, points: 1 }, 'the second sample only is read')
  // The second sample's segment is 0.75 of the ray (a sample spread by its square), 1000 cm long.
  assert.ok(Math.abs(partly.through[0] - Math.exp(-0.75 * 10)) < 1e-6)
})

/** A shadow ray of three samples along x, 1800 cm long (their points 100, 500 and 1300 cm out, their
 *  segments 1/9, 3/9 and 5/9 of the ray), over a material of an extinction of the point's distance
 *  over 10⁵ that leaves the layer past `top` centimetres: what is read, in order, and what it lets
 *  through. */
function shadowOrder(top: number) {
  const log: (string | number)[][] = []
  const { cloudShadow } = shaderRun<{
    cloudShadow: (rel: number[], toward: number[], o: object) => number[]
  }>(cloudTraceProgram(KEY), ['cloudShadow'], {
    cloudTrace: { samples: [0, 0, 1800, 0] },
    cloudShadowEach: 1 / 3,
    cloudProbeAt: (at: number[]) => (
      log.push(['probe', Math.round(at[0])]),
      { at: at[0], norm: at[0] > top ? 1 : 0.5 }
    ),
    cloudProbeDense: () => true,
    cloudPointOf: (probe: { at: number }, at: number[]) => (
      log.push(['point', Math.round(at[0]), Math.round(probe.at)]),
      { spot: { extinction: [at[0] / 1e5, 0, 0] }, norm: 0.5 }
    ),
  })
  const through = cloudShadow([0, 0, 0], [1, 0, 0], { count: 1, extinction: [1, 1, 1] })
  return { log, through: through[0] }
}

test('a shadow ray reads the probe of the sample after it before its own material, and none past its last', () => {
  const { log, through } = shadowOrder(Infinity)
  assert.deepEqual(log, [
    ['probe', 100],
    ['probe', 500],
    ['point', 100, 100],
    ['probe', 1300],
    ['point', 500, 500],
    ['point', 1300, 1300],
  ])
  // Each sample's extinction over its own segment: 1/9, 3/9, 5/9 of 18 m.
  const depth = (100 / 9 + (500 * 3) / 9 + (1300 * 5) / 9) / 1e5
  assert.ok(Math.abs(through - Math.exp(-depth * 18)) < 1e-12)
  // A ray that leaves the layer at its second sample stops there: the probe read ahead is the one more read.
  const out = shadowOrder(400)
  assert.deepEqual(
    out.log.filter(([kind]) => kind === 'point'),
    [['point', 100, 100]],
  )
  assert.equal(out.log.filter(([kind]) => kind === 'probe').length, 3)
  assert.ok(Math.abs(out.through - Math.exp((-100 / 9 / 1e5) * 18)) < 1e-12)
})

test('the ground bounce reads the material of the samples whose density bound is above 0 alone', () => {
  const run = (from: number) => {
    const world = counted(from)
    const { cloudGroundLight } = shaderRun<{
      cloudGroundLight: (rel: number[], air: object, lights: object) => number[]
    }>(cloudTraceProgram(KEY), ['cloudGroundLight'], {
      cloudTrace: { counts: [0, 0, 0, 1], ground: [0.4, 0.4, 0.4, 0] },
      PI: Math.PI,
      cloudPlanetEye: [0, 0, 636000100],
      cloudBottomCm: 636000000,
      ...world.stubs,
    })
    const lights = { count: 1, first: { raw: [1, 1, 1], toward: [0, 0, 1] } }
    cloudGroundLight([0, 0, 0], { first: [1, 1, 1], second: [1, 1, 1] }, lights)
    return world.reads
  }
  assert.deepEqual(run(Infinity), { probes: 5, points: 0 }, 'empty air: five probes, no material')
  assert.deepEqual(run(-Infinity), { probes: 5, points: 5 }, 'a full medium: every sample is read')
})

test('the shadow map pass reads the material of the samples whose density bound is above 0 alone', () => {
  const run = (from: number) => {
    const world = counted(from)
    const { shadowTrace } = shaderRun<{ shadowTrace: (p: number[]) => number[] }>(
      CLOUD_SHADOW_TRACE_PROGRAM.code,
      ['shadowTrace'],
      {
        cloudShadow: { ray: [0, 0, 0, 10], output: [1, 0, 4, 0] },
        shadowRay: () => ({ near: [0, 0, 0], tMin: 0, span: 1000, status: 0 }),
        shadowPartner: () => ({ ray: {}, sign: 1 }),
        shadowFootprint: () => undefined,
        shadowSpot: (_: object, along: number) => [along * 1000, 0, 0],
        ...world.stubs,
      },
    )
    shadowTrace([0, 0])
    return world.reads
  }
  assert.deepEqual(run(Infinity), { probes: 4, points: 0 }, 'empty air: four probes, no material')
  assert.deepEqual(run(-Infinity), { probes: 4, points: 4 })
})

/** The text of the function `name` of a program: from its header to the next top-level function. */
const functionText = (code: string, name: string) => {
  const from = code.indexOf(`fn ${name}(`)
  const to = code.indexOf('\nfn ', from + 1)
  return code.slice(from, to < 0 ? undefined : to)
}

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

test('a sample that holds no medium leaves before any light is gathered, at the floor of the extinction', () => {
  const code = wgslSource(cloudTraceProgram(KEY))
  const step = code.slice(code.indexOf('fn cloudSampleStep('))
  const leaves = step.indexOf('return;')
  assert.ok(step.indexOf('!any(spot.extinction>vec3f(0.0))') < leaves)
  assert.ok(step.indexOf('!any(spot.emissive!=vec3f(0.0))') < leaves)
  assert.ok(step.indexOf('exp(-CLOUD_SAFE_EXTINCTION*dtMeters)') < leaves)
  for (const light of ['cloudAirToLights(', 'cloudShadowsToLights(', 'cloudLocalLights('])
    assert.ok(step.indexOf(light) > leaves, `${light} after the shortcut`)
  assert.ok(step.includes('max(spot.extinction.x*o.extinction,vec3f(CLOUD_SAFE_EXTINCTION))'))
})

test('a program with no lamp holds no line of them along a ray, and one with lamps reads them', () => {
  const none = wgslSource(cloudTraceProgram({ ...KEY, localLights: false }))
  assert.ok(!none.includes('lamps[m]') && !none.includes('let lamps='))
  const lit = wgslSource(cloudTraceProgram({ ...KEY, localLights: true }))
  assert.ok(lit.includes('let lamps=cloudLocalLights(rel,o);') && lit.includes('+lamps[m]'))
})

test('the layout’s texture gradients of a point are worked out once, by its site, and the material reads them from it', () => {
  const code = cloudTraceProgram(KEY)
  const worked = (name: string) => functionText(code, name).split('cloudLayoutGrad(').length - 1
  assert.ok(
    code.includes('struct CloudSite{place:vec3f,pattern:vec4f,gx:vec2f,gy:vec2f,distortion:f32,}'),
  )
  assert.equal(worked('cloudSiteAt'), 2, 'the site: one for each screen axis')
  for (const name of ['cloudMaterialAt', 'cloudLightning', 'cloudStormEmissive'])
    assert.equal(worked(name), 0, `${name} reads the site’s`)
})

test('the default program marches the cloud’s shadow toward each light and binds no shadow map', () => {
  const code = cloudTraceProgram(KEY)
  assert.ok(code.includes('cloudShadow(rel,lights.first.toward,o)'))
  assert.ok(code.includes('cloudShadow(rel,lights.second.toward,o)'))
  assert.ok(code.includes('fn cloudShadow(rel:vec3f,toward:vec3f,o:CloudOctaves)'))
  assert.ok(!code.includes('cloudMapShadow') && !code.includes('cloudShadowBlock'))
  assert.equal(cloudTraceHasExtra(KEY), false, 'no group 2 for the plain program')
})

test('a material that does not march its shadow reads the maps of the lights: nothing is marched', () => {
  const code = cloudTraceProgram(FROM_MAP)
  assert.ok(code.includes('cloudMapShadow(rel,0u,o)'))
  assert.ok(code.includes('cloudMapShadow(rel,1u,o)'))
  assert.ok(!code.includes('cloudShadow(rel'), 'no march toward a light')
  assert.ok(!code.includes('fn cloudShadow('), 'and none declared')
  assert.ok(code.includes('@group(2) @binding(9) var<uniform> cloudShadowBlock:CloudShadowBlock;'))
  assert.ok(code.includes('fn cloudShadowDepth(k:u32,P:vec3f)->f32{'))
  assert.deepEqual(
    cloudTraceExtraLayoutEntries(FROM_MAP).map((entry) => entry.binding),
    [9, 10, 11, 12],
    'the block, the two maps and their sampler, in group 2',
  )
  assert.notEqual(cloudTraceKeyText(KEY), cloudTraceKeyText(FROM_MAP), 'a program of its own')
})

test('the shade read from a map is exp(-d) for the first order and exp(-d e^n) for the order n', () => {
  const { cloudMapShadow } = shaderRun<{
    cloudMapShadow: (rel: number[], k: number, o: { count: number }) => number[]
  }>(cloudTraceProgram(FROM_MAP), ['cloudMapShadow'], {
    cloudOrigin: [0, 0, 0],
    cloudMaterial: { multiScatter: [0.6, 0.25, 0.18, 2] },
    // The optical depth of light 1's map at the point, 100 m from the eye along x.
    cloudShadowDepth: (k: number, p: number[]) => (k === 1 && p[0] === 100 ? 0.8 : 0),
  })
  const through = cloudMapShadow([10000, 0, 0], 1, { count: 3 })
  assert.deepEqual(through, [Math.exp(-0.8), Math.exp(-0.8 * 0.25), Math.exp(-0.8 * 0.25 ** 2)])
  assert.deepEqual(cloudMapShadow([10000, 0, 0], 0, { count: 3 }), [1, 1, 1], 'light 0: none')
})

test('a debug view marches every sample and writes its channels in place of the luminance’s; the default program holds none of it', () => {
  const none = cloudTraceProgram(KEY)
  const density = cloudTraceProgram({ ...KEY, debugView: 1 })
  const table = cloudTraceProgram({ ...KEY, emptySpace: true, debugView: 2 })
  const noTable = cloudTraceProgram({ ...KEY, debugView: 2 })
  // The default program is the plain march: no debug constant, counter, read of the table's start or branch.
  assert.doesNotMatch(none, /CLOUD_DEBUG_VIEW|cloudDebug|cloudStartCm/)
  assert.match(none, /if\(!cloudProbeDense\(probe\)\)\{/)
  assert.match(none, /if\(all\(m\.seen\.transmittance<vec3f\(cloudTrace\.layer\.w\)\)\)\{break;\}/)
  assert.match(
    none,
    /fn cloudLight\(c:vec4f\)->vec4f\{return vec4f\(preExposed\(c\.rgb\),c\.a\);\}/,
  )
  assert.match(density, /const CLOUD_DEBUG_VIEW:u32=1u;/)
  assert.match(table, /const CLOUD_DEBUG_VIEW:u32=2u;/)
  // The empty-space output is asked at the froxel's bounding radius only with the table.
  assert.match(table, /cloudMaterialEmptySpace\(rel,0\.5\*cloudTrace\.empty\.x\*1\.73\)<=0\.0/)
  assert.doesNotMatch(noTable, /cloudMaterialEmptySpace\(rel,0\.5/)
  // A debug march keeps the samples the density bound empties, ends at no opacity limit and starts at no table distance.
  for (const debug of [density, table, noTable]) {
    const march = functionText(debug, 'cloudMarch')
    assert.doesNotMatch(march, /if\(!cloudProbeDense\(probe\)\)/)
    assert.doesNotMatch(march, /\{break;\}\n {2}continuing/)
    assert.match(debug, /if\(cloudDebugEmpty\(rel,probe\)\)\{cloudDebugZero\+\+;\}/)
    assert.match(
      debug,
      /fn cloudStartSteps\(p:vec2u,t:ptr<function,f32>,stepT:f32\)->u32\{return 0u;\}/,
    )
    assert.match(debug, /fn cloudEmptyStep\(\)->u32\{return 0u;\}/)
  }
})
