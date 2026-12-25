import assert from 'node:assert/strict'
import test from 'node:test'
import { goldenSpiral } from '../../../../../math/src/vector/goldenSpiral.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { EYE_MARK_SHADER } from './eyeMarker.ts'
import { sceneVisualizeWgsl } from './sceneVisualizeWgsl.ts'
import { sceneReachOf } from './sceneVisualize.ts'
import { VISUALIZE_MODE } from '../visualizeModes.ts'

test('the scene view marches the camera ray through the field to the probes’ coverage and reads the cache at the hit, the probes and the sky past it', () => {
  const code = sceneVisualizeWgsl('rgba16float', 3, false, false, false)
  // the scene view marches the camera ray through the field, reads the cache at the hit and the sky past it
  {
    assert.match(
      code,
      /let marched=gdfTraceRay\(start,d,scene\.trace\.x,reach,mix\(0\.8,1\.0,noise\),false,false,/,
    )
    assert.match(code, /scGlobalHit\(start,d,marched,spread,false,-1\.0,/)
    assert.match(code, /else\{seen=skyProbeRadiance\(d\);\}/)
    assert.match(code, /@fragment fn sceneVisualizeFs/)
    assert.doesNotMatch(code, /occlusionAtlas|irradianceAtlas/)
  }
  // where the probes cover the eye the trace ends at their coverage and their eight probes give the far light
  {
    assert.match(code, /cover=cacheCoverage\(eye,0\.5\);/)
    assert.match(code, /reach=min\(reach,cover\.minTrace\*f32\(BOUNCE_CM\)\)/)
    assert.match(code, /for\(var i=0u;i<8u;i\+\+\)\{/)
    assert.match(code, /mix\(out\.radiance,skyProbeRadiance\(d\),out\.sky\)/)
  }
})

test('the eye mark takes the finest level that holds the eye half a cell inside its edge', () => {
  assert.match(EYE_MARK_SHADER, /markPointBiased\(bounce\.eye\.xyz,0\.5,0u\);/)
  assert.match(EYE_MARK_SHADER, /@workgroup_size\(1\)/)
})

test('the view reads a probe of the cache as every ray reads it: along the way to where the ray leaves its sphere, as it is', () => {
  // The read the view probes take (`cacheProbeWay`, `cacheReadRay.test.ts`): a probe holding 1 every way gives a ray 1, from any point.
  // The view scaled it by t² over the radius times the cosine, a factor of solid angle, which the engine's read dropped (#1598).
  const code = sceneVisualizeWgsl('rgba16float', 3, false, false, false)
  const ways: number[][] = []
  const { sceneProbe } = shaderRun<{
    sceneProbe: (
      level: number,
      cell: number[],
      P: number[],
      d: number[],
      mip: number,
    ) => { radiance: number[]; sky: number }
  }>(code, ['sceneProbe'], {
    scene: { size: [0, 0, 1.5, 0], flags: [0, 0, 0, 0] },
    bounce: { levels: [{ spacing: 1, base: [0, 0, 0] }] },
    cacheSlotOf: () => 1,
    cacheMinTrace: () => 2,
    probePosition: (cell: number[], spacing: number) => cell.map((c) => c * spacing),
    fieldRadiance: (_slot: number, towards: number[]) => (ways.push(towards), [1, 1, 1]),
    visSky: () => 0,
  })
  for (const d of goldenSpiral(32)) {
    const seen = sceneProbe(0, [1, 0, 0], [0.3, 0.4, 0.2], d, 0).radiance
    assert.ok(
      seen.every((c) => Math.abs(c - 1) < 1e-12),
      `along ${d}: ${seen}`,
    )
  }
  // Each way ends on the sphere of 1.5 × 2 metres round the probe.
  for (const way of ways) assert.ok(Math.abs(Math.hypot(...way) - 3) < 1e-9, `${way}`)
})

test("the reflection view marches as far as the reflections' rays reach, not the probes'", () => {
  // The view of the scene a reflection ray meets stopped at the probes' 200 m: from a high camera it
  // showed sky where the reflections met towers (#1342). The other modes keep the view's own reach.
  const image = {
    settings: { values: { viewProbeMaxTraceDistance: 200 } },
    fog: { traceDistance: 2000 },
  } as unknown as Parameters<typeof sceneReachOf>[2]
  const view = { sceneMaxTrace: 100000 }
  assert.equal(sceneReachOf(VISUALIZE_MODE.reflectionView, view, image), 200000)
  assert.equal(sceneReachOf(VISUALIZE_MODE.scene, view, image), 100000)
})
