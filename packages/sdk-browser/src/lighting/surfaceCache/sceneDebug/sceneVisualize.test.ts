import assert from 'node:assert/strict'
import test from 'node:test'
import { GOLDEN_ANGLE } from '../../../../../math/src/constants.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { EYE_MARK_SHADER } from './eyeMarker.ts'
import { sceneVisualizeWgsl } from './sceneVisualizeWgsl.ts'

test('the scene view marches the camera ray through the field, reads the cache at the hit and the sky past it', () => {
  const code = sceneVisualizeWgsl('rgba16float', 3, false, false, false)
  assert.match(
    code,
    /let marched=gdfTraceRay\(start,d,scene\.trace\.x,reach,mix\(0\.8,1\.0,noise\),false,false,/,
  )
  assert.match(code, /scGlobalHit\(start,d,marched,spread,false,-1\.0,/)
  assert.match(code, /else\{seen=skyProbeRadiance\(d\);\}/)
  assert.match(code, /@fragment fn sceneVisualizeFs/)
  assert.doesNotMatch(code, /occlusionAtlas|irradianceAtlas/)
})

test('where the probes cover the eye the trace ends at their coverage and their eight probes give the far light', () => {
  const code = sceneVisualizeWgsl('rgba16float', 3, false, false, false)
  assert.match(code, /cover=cacheCoverage\(eye,0\.5\);/)
  assert.match(code, /reach=min\(reach,cover\.minTrace\*f32\(BOUNCE_CM\)\)/)
  assert.match(code, /for\(var i=0u;i<8u;i\+\+\)\{/)
  assert.match(code, /mix\(out\.radiance,skyProbeRadiance\(d\),out\.sky\)/)
})

test('the eye mark takes the finest level that holds the eye half a cell inside its edge', () => {
  assert.match(EYE_MARK_SHADER, /markPointBiased\(bounce\.eye\.xyz,0\.5,0u\);/)
  assert.match(EYE_MARK_SHADER, /@workgroup_size\(1\)/)
})

test('the view reads a probe of the cache as every ray reads it: along the way to where the ray leaves its sphere, as it is', () => {
  // The read the screen probes take (`cacheProbeWay`, `cacheReadRay.test.ts`): a probe holding 1 every way gives a ray 1, from any point.
  // The view scaled it by t² over the radius times the cosine, the reference's factor of solid angle, which the engine's read dropped (#1598).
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
  for (let k = 0; k < 32; k++) {
    const z = 1 - (2 * (k + 0.5)) / 32
    const r = Math.sqrt(1 - z * z)
    const d = [r * Math.cos(k * GOLDEN_ANGLE), r * Math.sin(k * GOLDEN_ANGLE), z]
    const seen = sceneProbe(0, [1, 0, 0], [0.3, 0.4, 0.2], d, 0).radiance
    assert.ok(
      seen.every((c) => Math.abs(c - 1) < 1e-12),
      `along ${d}: ${seen}`,
    )
  }
  // Each way ends on the sphere of 1.5 × 2 metres round the probe.
  for (const way of ways) assert.ok(Math.abs(Math.hypot(...way) - 3) < 1e-9, `${way}`)
})
