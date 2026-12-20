// The trace's per-light rules, read from the shipped WGSL: a hair pixel's receiver plane faces the
// light, and only a local light of no width drops its steps (a sun's rays march theirs, its disk
// of no width or not; a light of no ray takes its filtered read and marches nothing), and a ray's point on the light's disk: a sun's by the
// exact map, a local light's by the approximate equal-area one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { functionsOf } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { PAGED_SHADOW_TRACE_COMMON_WGSL } from './traceCommonWgsl.ts'
import { approxDiskMap, uniformDiskConcentric } from '../../../../../../math/src/wgsl/sampling.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../../modules/shadows/kit.fixture.ts'
import { pagedShadowLayout } from '../layout.ts'
import { pagedShadowSampleLightWgsl } from '../sampleLightWgsl.ts'
import { pagedShadowFragmentTraceWgsl } from '../../../direct/shadowTraceWgsl.ts'
import { PAGED_SHADOW_TRACE_KINDS_BOTH } from './traceWgsl.ts'
import { PAGED_SHADOW_UNFILTERED_RAYS } from '../../../../../../sdk-core/src/contracts/shadowMapOptions.ts'
import { forwardPool } from '../../../direct/shadowBindings.ts'
import { wgslSource } from '../../../../../../math/src/wgsl/source.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'

const CODE = pagedShadowSunsProjectionWgsl(
  pagedShadowLayout({
    coverMode: 'suns',
    fullMapCapacity: 127,
    sunMapCapacity: 35,
  }),
)
const trace = functionsOf(CODE, ['pagedShadowTraceLight'])

test("the trace of a light faces a hair pixel's plane to it, drops the steps of a point source only, traces every ray of a lane and starts a covered local map at the footprint's mip", () => {
  // a hair pixel's receiver plane faces the light: the slope reads the axis, not the normal
  {
    assert.match(trace, /let n=select\(pixel\.info\.worldNormal,axis,pixel\.info\.hair\);/)
    assert.match(trace, /intoFrame\(basis,n\)/)
    assert.match(trace, /pagedShadowDepthGradientUv\(pd,pInMap,n\)/)
    assert.doesNotMatch(trace, /pixel\.info\.worldNormal[^,]/)
  }
  // only a local light's point source drops its steps; a sun's disk of no width keeps them
  {
    assert.match(trace, /if\(s==0\.0&&!directional\)\{stepCount=0;\}/)
    assert.doesNotMatch(trace, /if\(s==0\.0\)\{stepCount=0;\}/)
  }
  // every lane traces exactly its ray count: no vote stops the loop, the result holds the count
  {
    assert.match(trace, /for\(var i=0u;i<rays;i\+\+\)\{\n {2}if\(traced\)\{/)
    assert.match(trace, /result\.rayCount=rays;/)
    assert.doesNotMatch(trace, /stopIndex|\bstopped=|pagedShadowVote|subgroupAll/)
  }
  // a local map with a receiver cover starts its rays at the receiver footprint's mip, never finer than its own
  {
    assert.match(
      trace,
      /if\(!directional&&pd\.useCover\)\{\s*lightMap\.mip=pagedShadowLocalMipAt\(pd,pInMap,pixel\.sceneDepth,pagedShadowView\.viewToClip,pagedShadowView\.viewPixels\.xy,0\.0\);\s*\}/,
    )
  }
})

test('the surface info of an opaque pixel carries the hair model of its flags', () => {
  const surface = functionsOf(CODE, ['pagedShadowSurfaceOf'])
  assert.match(surface, /r\.hair=pixelModelOf\(flag\)==\d+u;/)
})

test("a sun's ray takes the exact square-to-disk map, a local light's the approximate one", () => {
  assert.match(trace, /pagedShadowConeDirection\(basis,s,disk\)/)
  assert.match(
    functionsOf(PAGED_SHADOW_TRACE_COMMON_WGSL, ['pagedShadowLightDisk']),
    /fn pagedShadowLightDisk\(directional:bool,E:vec2f\)->vec2f\{\s*if\(directional\)\{return uniformDiskConcentric\(E\);\}\s*return approxDiskMap\(E\);/,
  )
  const { approxDiskMap: disk } = shaderRun<{
    approxDiskMap: (e: number[]) => number[]
  }>(approxDiskMap, ['approxDiskMap'], {})
  const near = (got: number[], want: number[], label: string) =>
    want.forEach((v, k) => {
      assert.ok(Math.abs(got[k]! - v) < 1e-6, `${label}: ${got} is not ${want}`)
    })
  // The exact map takes the same points to the same places on the circle: the middle of a side, a corner.
  const { uniformDiskConcentric: exact } = shaderRun<{
    uniformDiskConcentric: (e: number[]) => number[]
  }>(uniformDiskConcentric, ['uniformDiskConcentric'], {})
  near(exact([0.5, 0.5]), [0, 0], 'exact centre')
  near(exact([1, 0.5]), [1, 0], 'exact middle of a side')
  near(exact([0, 0]), [-Math.SQRT1_2, -Math.SQRT1_2], 'exact corner')
  // The square's centre, the middle of a side, a corner: the point on the disk the map sends it to.
  near(disk([0.5, 0.5]), [0, 0], 'centre')
  near(disk([1, 0.5]), [1, 0], 'middle of a side')
  near(disk([0.5, 0]), [0, -1], 'middle of the bottom')
  near(disk([0, 0]), [-Math.SQRT1_2, -Math.SQRT1_2], 'corner')
  // Any point of the square lands inside the unit disk, in the square point's quadrant.
  for (let i = 0; i <= 16; i++)
    for (let j = 0; j <= 16; j++) {
      const [x, y] = disk([i / 16, j / 16])
      assert.ok(x * x + y * y <= 1 + 1e-6, `(${i}, ${j}) leaves the disk`)
      const side = Math.sign(i - 8)
      assert.ok(Math.sign(x) === side || Math.abs(x) < 1e-6, `x of (${i}, ${j})`)
    }
})

test("a ray's cosine is its cone's own: finite where the sine reaches 1, and the direction's z", () => {
  const { pagedShadowConeDirection } = shaderRun<{
    pagedShadowConeDirection: (
      basis: object,
      s: number,
      disk: number[],
    ) => { dir: number[]; cosTheta: number }
  }>(PAGED_SHADOW_TRACE_COMMON_WGSL, ['pagedShadowConeDirection'], {})
  const basis = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
  const inside = pagedShadowConeDirection(basis, 1, [0.6, 0])
  assert.ok(Math.abs(inside.cosTheta - 0.8) < 1e-6)
  assert.equal(inside.dir[2], inside.cosTheta)
  // The disk's rim one ulp-scale past the unit sine: the cosine is 0, not NaN.
  const rim = pagedShadowConeDirection(basis, 1, [1 + 2 ** -20, 0])
  assert.equal(rim.cosTheta, 0)
  assert.ok(rim.dir.every(Number.isFinite))
})

// The local mip rule, run: a pixel's footprint in the map (an identity view and map, a unit at depth
// one a thousandth of a view of 1000 pixels: 32.768 texels of the level-0 grid, log2 = 5.04), the
// map's resolution bias, the pool's pressure bias and the extra bias added before the floor, held to
// the mode's mips (all, the even ones, the odd ones) and to the map's finest.
test('the local mip of a pixel: footprint, biases, mode and finest', () => {
  const identity = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const mipAt = (
    over: { levelBias?: number; finestMip?: number },
    pagedShadow: { pressureBias: number; mipModeLocal: number },
    extraBias: number,
  ) =>
    shaderRun<{ pagedShadowLocalMipAt: (...args: unknown[]) => number }>(
      CODE,
      ['pagedShadowLocalMipAt'],
      {
        pagedShadow,
      },
    ).pagedShadowLocalMipAt(
      { shiftedToMapUv: identity, lightViewToClip: identity, levelBias: 0, finestMip: 0, ...over },
      [0, 0, 0],
      0,
      identity,
      [1000, 1000],
      extraBias,
    )
  const all = { pressureBias: 0, mipModeLocal: 0 }
  assert.equal(mipAt({}, all, 0), 5)
  assert.equal(mipAt({}, all, 1), 6, 'the extra bias is added before the floor')
  assert.equal(mipAt({ levelBias: 1 }, all, 0), 6, 'the map bias')
  assert.equal(mipAt({}, { ...all, pressureBias: 1 }, 0), 6, 'the pool pressure bias')
  assert.equal(mipAt({}, { ...all, mipModeLocal: 1 }, 1), 6, 'the even mips: 6 stays')
  assert.equal(mipAt({}, { ...all, mipModeLocal: 1 }, 0), 4, 'the even mips: 5 drops to 4')
  assert.equal(mipAt({}, { ...all, mipModeLocal: 2 }, 0), 5, 'the odd mips: 5 stays')
  assert.equal(mipAt({}, { ...all, mipModeLocal: 2 }, 1), 7, 'the odd mips: 6 rises to 7')
  assert.equal(mipAt({ finestMip: 6 }, all, 0), 6, 'never finer than the map')
})

test("the depth of field bias is on a pixel's read of a sun's level, off a translucent one-sample read", () => {
  assert.match(trace, /pagedShadowLightMapAt\(light,P,pixel\.sceneDepth\)/)
  assert.match(
    functionsOf(CODE, ['pagedShadowLightMapAt']),
    /pagedShadowSampledLevel\(base,d2,sceneDepth\)/,
  )
  const sample = functionsOf(wgslSource(pagedShadowSampleLightWgsl(forwardPool(0))), [
    'pagedShadowSampleLight',
  ])
  assert.match(sample, /pagedShadowLightMapAt\(light,shifted,-1\.0\)/)
})

test("a sun's ray is its axis moved across by the disk point times its radius, normalised", () => {
  const { pagedShadowSunDirection } = shaderRun<{
    pagedShadowSunDirection: (basis: object, radius: number, disk: number[]) => number[]
  }>(PAGED_SHADOW_TRACE_COMMON_WGSL, ['pagedShadowSunDirection'], {})
  const basis = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
  const length = Math.hypot(0.3, 1)
  const dir = pagedShadowSunDirection(basis, 0.3, [1, 0])
  assert.ok(Math.abs(dir[0] - 0.3 / length) < 1e-6)
  assert.ok(Math.abs(dir[2] - 1 / length) < 1e-6)
})

test('only a fragment’s own trace takes a floor of unfiltered rays: a projection trace reads the view’s count, a light of no ray keeps its tap', () => {
  const floor = `let rays=select(viewRays,max(viewRays,${PAGED_SHADOW_UNFILTERED_RAYS}u),viewRays>0u);`
  assert.ok(
    trace.includes(
      'let rays=select(pagedShadowView.traceRays.y,pagedShadowView.traceRays.x,PAGED_SHADOW_TRACE_KINDS==1u);',
    ),
  )
  assert.ok(!trace.includes('viewRays'))
  // A fragment's own trace is never filtered by the mask denoise: it takes the floor whatever the frame.
  const lone = functionsOf(
    wgslSource(
      pagedShadowFragmentTraceWgsl(0, { view: 0, noise: 1 }, PAGED_SHADOW_TRACE_KINDS_BOTH),
    ),
    ['pagedShadowTraceLight'],
  )
  assert.ok(lone.includes(floor))
  assert.ok(
    lone.includes(
      'let viewRays=select(pagedShadowView.traceRays.y,pagedShadowView.traceRays.x,directional);',
    ),
  )
  // The filtered read tests the effective count, so no ray stays no ray.
  for (const text of [trace, lone])
    assert.match(text, /if\(rays==0u\)\{\n\s*if\(directional\)\{result=pagedShadowSunFiltered\(/)
})
