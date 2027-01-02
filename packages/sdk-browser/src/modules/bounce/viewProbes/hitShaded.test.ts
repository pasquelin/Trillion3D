// The view probes' hit shading (`hitShadedWgsl.ts`, `hitShadedStage.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { hit } from '../../../lighting/bounce/hitShading.fixture.ts'
import { singleBounceLightWord } from '../../../lighting/rays/hit/listPasses.ts'
import { HIT_LIGHT_MODE } from '../../../lighting/rays/hit/constants.ts'
import { reservedNames } from '../../../gpu/core/wgslNames.fixture.ts'
import {
  probeLitCompactProgram,
  probeLitDirectProgram,
  probeLitFinishProgram,
} from './hitShadedWgsl.ts'
import { probeHitShadedOf, releaseProbeHitShaded } from './hitShadedStage.ts'
import type { LitListResources } from '../../../lighting/rays/hit/listPasses.ts'
import type { CacheHitShading } from '../cache/cacheHitShaded.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { hitShadingProbesRun } from '../../../../../sdk-core/src/contracts/hitShadingOptions.ts'
import { SP_LIT_MARK, traceTracedShader } from './traceTracedWgsl.ts'

test('the probes light their hits only in the hit shading mode, with one bounce, no refraction and no cube capture whatever the reflections ask', () => {
  assert.equal(hitShadingProbesRun(hit()), true)
  assert.equal(
    hitShadingProbesRun(hit({ hardwareTraceShadingMode: 'hitShadingForReflections' })),
    false,
  )
  const word = singleBounceLightWord(hit())
  assert.equal((word >> HIT_LIGHT_MODE.bouncesShift) & 127, 1)
  assert.equal((word >> HIT_LIGHT_MODE.refractionsShift) & 127, 0)
  assert.equal(word & HIT_LIGHT_MODE.captures, 0)
  assert.equal(word & 3, 2)
  assert.ok((word & HIT_LIGHT_MODE.direct) !== 0)
})

test('the hit shading a view kept is given back when the mode turns off, and the view counts it in its bytes', () => {
  let disposed = 0
  const kept = { dispose: () => disposed++, bytes: 64 } as unknown as LitListResources
  const state = { hitShaded: kept, resources: {} } as unknown as Parameters<
    typeof probeHitShadedOf
  >[1]
  const off = hit({ hardwareTraceShadingMode: 'hitShadingForReflections' })
  const none = probeHitShadedOf(
    {} as GPUDevice,
    state,
    {} as ViewProbeSettings,
    { settings: off } as CacheHitShading,
    {} as SceneRays,
    {} as Parameters<typeof probeHitShadedOf>[5],
    (() => undefined) as unknown as Parameters<typeof probeHitShadedOf>[6],
  )
  assert.equal(none, undefined)
  assert.equal(disposed, 1)
  assert.equal(state.hitShaded, undefined)
  releaseProbeHitShaded(state)
  assert.equal(disposed, 1)
})

test('the stage that casts through the triangles marks a hit on a triangle with its material key and lights nothing from the imprints', () => {
  const marking = traceTracedShader(8, [4, 4], false, undefined, undefined, true)
  const plain = traceTracedShader(8, [4, 4], false)
  assert.match(
    marking,
    new RegExp(
      `spTracedMark=${SP_LIT_MARK}u\\|\\(litMaterialKey\\(hit\\.placement,hit\\.record\\)&0x7fffu\\)`,
    ),
  )
  assert.ok(!marking.includes('out.radiance=tracedHitLight'))
  assert.ok(marking.includes('if(ray.hit&&spTracedMark==0u){ray.radiance+=spSkyLeak'))
  assert.ok(plain.includes('if(ray.hit){ray.radiance+=spSkyLeak'))
  assert.ok(plain.includes('out.radiance=tracedHitLight') && !plain.includes('spTracedMark'))
})

test('the compaction keeps the rays whose end is not left to the probe cache and whose texel is marked, with the distance of the hit', () => {
  const text = probeLitCompactProgram(8, [4, 4])
  assert.match(
    text,
    /word==SP_FAR_PENDING\|\|\(textureLoad\(marks,texel,0\)\.r&4160749568u\)!=4160749568u/,
  )
  assert.match(text, /bitcast<u32>\(spHitDistance\(word\)\)/)
})

test('no packed light, a blue of two or more included, carries the mark', () => {
  // The brightest word packLight writes: each channel at its largest field (blue 30<<5|31 in the top ten bits).
  const brightest = ((30 << 5) | 31) * 2 ** 22 + (((30 << 6) | 63) << 11) + ((30 << 6) | 63)
  assert.notEqual((brightest & SP_LIT_MARK) >>> 0, SP_LIT_MARK)
  assert.equal(((0x7fff | SP_LIT_MARK) & SP_LIT_MARK) >>> 0, SP_LIT_MARK)
})

test('the two lighting passes cast the ray again as the stage did, read the imprints, fog and dither where asked, and hold the light under the pre-exposure', () => {
  // the first pass casts the ray again as the stage cast it, from a hair short of the hit, and a sun shadow ray runs the furthest a probe looks
  {
    const text = probeLitDirectProgram(8, [4, 4])
    assert.match(text, /let flags=stAvoidFlags\(u32\(sp\.tracedHit\.z\)\);/)
    assert.match(text, /litSunReach\(\)->f32\{return spMaxTrace\(\);\}/)
    assert.match(
      text,
      /litBackFaceEnds\(hit:StHit\)->bool\{return !hit\.frontFace&&!hit\.twoSided;\}/,
    )
    assert.match(text, /fn litPath\(/)
  }
  // the second pass reads the imprints for their indirect light, adds the leaking sky light, fogs only where asked and dithers by the tile noise
  {
    const dry = probeLitFinishProgram(8, [4, 4], false)
    const fogged = probeLitFinishProgram(8, [4, 4], true)
    assert.match(dry, /spSkyLeak\(direction,found\)/)
    assert.ok(!dry.includes('spRayFogged(radiance') && fogged.includes('spRayFogged(radiance'))
    assert.match(dry, /ditherLight\(preExposed\(lit\),noise\)/)
    assert.match(dry, /scConeTangent\(look\.cone\)\*hitCm/)
  }
  // the probes’ lights are strengthened under the exposure of the view’s image (its own word of the parameters), held under its pre-exposure in the first pass and divided out in the second, which writes a finite light
  {
    const direct = probeLitDirectProgram(8, [4, 4])
    const finish = probeLitFinishProgram(8, [4, 4], true)
    assert.match(direct, /let exposure=bitcast<f32>\(sp\.lit\.y\);/)
    for (const text of [direct, finish])
      assert.match(text, /fn litScale\(\)->f32\{return max\(view\.preExposure\.x,1\.0e-6\);\}/)
    assert.match(finish, /radiance\+=base\.xyz\/litScale\(\);/)
    assert.match(finish, /let lit=makeFinite3\(spRayFogged\(/)
  }
})

test('the passes name no reserved word', () => {
  for (const text of [
    probeLitCompactProgram(8, [4, 4]),
    probeLitDirectProgram(8, [4, 4]),
    probeLitFinishProgram(8, [4, 4], true),
  ]) {
    assert.deepEqual(reservedNames(text), [])
  }
})
