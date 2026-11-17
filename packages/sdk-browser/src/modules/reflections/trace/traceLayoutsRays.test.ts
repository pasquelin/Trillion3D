// The reflection trace's ray texture and program text: what the ray generation writes and the stages
// read, the screen hit and miss, the field's coarse mip, and the counting program's declarations.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REFLECTION_TRACE_BINDINGS as B,
  traceLayouts,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import { REFLECTION_RAY_FORMAT } from '../../../lighting/reflections/grids.ts'
import { reflectionTraceShader } from './trace.ts'
import {
  device,
  filterableDevice,
  reached,
} from '../../../lighting/reflections/trace/traceLayouts.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'

test('the ray generation writes each ray: its direction and its cone angle in the four half floats of two words beside the depth of its pixel, which the stages trace and the resolve reads, its pdf the inverse of the cone', () => {
  const program = reflectionTraceShader(false)
  assert.equal(REFLECTION_RAY_FORMAT, 'r32uint')
  assert.ok(
    program.includes(
      'let words=reflectionRayWords(ray.R,select(cone,-cone,isFirstPerson(own.flags)));',
    ),
    'the sign of the cone angle tells a first-person pixel',
  )
  assert.ok(
    program.includes(
      'textureStore(surfaceRays,texel,REFLECTION_RAY_DIRECTION,vec4u(words.x,0u,0u,0u));',
    ),
  )
  assert.ok(
    program.includes(
      'textureStore(surfaceRays,texel,REFLECTION_RAY_CONE,vec4u(words.y,0u,0u,0u));',
    ),
  )
  assert.ok(
    program.includes(
      'textureStore(surfaceRays,texel,REFLECTION_RAY_DEPTH,vec4u(bitcast<u32>(-surfaceDepthAt(layer,coord)),0u,0u,0u));',
    ),
    'a pixel that casts no ray keeps its depth negated',
  )
  // A mirror's ray is drawn from no distribution: its cone is the least angle; any other's is that of its ray's pdf.
  assert.ok(program.includes('if(own.top<0.001){return REFLECTION_MIN_CONE;}'))
  assert.ok(
    program.includes(
      'return reflectionRayCone(own.topN,own.V,ray.axis.xyz,vec2f(ray.along,ray.alpha),ray.R);',
    ),
  )
  assert.ok(program.includes('fn reflectionPdfOfCone(cone:f32)->f32{return 1.0/abs(cone);}'))
  assert.ok(
    !program.includes('fn rayPack') && !program.includes('fn rayDirection'),
    'no octahedral word',
  )
  // The generation writes them; the stages read them as the storage they are written through, the resolve sampled, no one else.
  for (const entry of ['generateRays', 'traceScreen', 'traceScene', 'clearTracing'])
    assert.ok(reached(program, entry).has(B.rays), `${entry} reaches the rays as storage`)
  assert.ok(reached(program, 'resolveSurface').has(B.raysRead))
  for (const entry of ['classifyTiles', 'temporalSurface', 'bilateralOpaque'])
    assert.ok(
      !reached(program, entry).has(B.rays) && !reached(program, entry).has(B.raysRead),
      `${entry} does not read them`,
    )
  const layouts = traceLayouts(device, false) as unknown as Record<
    string,
    { entries: { binding: number; storageTexture?: { access: string; format: string } }[] }
  >
  const written = layouts.generate.entries.find(({ binding }) => binding === B.rays)
  assert.deepEqual(
    [written?.storageTexture?.access, written?.storageTexture?.format],
    ['read-write', 'r32uint'],
  )
  assert.ok(layouts.resolve.entries.some(({ binding }) => binding === B.raysRead))
  assert.ok(
    !layouts.classify.entries.some(({ binding }) => binding === B.rays),
    'the classification writes none',
  )
})

test('a screen hit is final and a miss is listed with the distance it reached: no partial answer is kept, no confidence chain', () => {
  const program = reflectionTraceShader(false)
  assert.ok(
    program.includes(
      'return ReflectionMissed(vec2u(g.x|(g.y<<16u),(bitcast<u32>(b.distance)&~1u)|select(0u,1u,reflectionScreenMet)),true);',
    ),
  )
  assert.ok(
    program.includes(
      'reflectionSceneStage(own.P,own.topN,stored.ray,bitcast<f32>(missed.y),g,stored.cone,stored.firstPerson)',
    ),
  )
  assert.ok(program.includes('reflectionScreenMet=(missed.y&1u)!=0u;'), 'the scene stage is told')
  for (const gone of ['partialOut', 'partialIn', 'reflectionChain', 'reflectionTake', 'confidence'])
    assert.ok(!program.includes(gone), gone)
  assert.ok(!('partialOut' in B) && !('partialIn' in B))
})

test('the field’s coarse mip is a filterable texture sampled once through the field’s sampler where the device has float32-filterable, else an unfilterable one read by loads', () => {
  const mipOf = (gpu: GPUDevice) =>
    (
      traceLayouts(gpu, false).scene as unknown as {
        entries: { binding: number; texture?: { sampleType: string } }[]
      }
    ).entries.find(({ binding }) => binding === B.field + 3)?.texture?.sampleType
  assert.equal(mipOf(device), 'unfilterable-float')
  assert.equal(mipOf(filterableDevice), 'float')
  const program = (filterable: boolean) =>
    reflectionTraceShader(
      false,
      false,
      'none',
      WORD_LIGHT_FORMAT,
      undefined,
      undefined,
      undefined,
      filterable,
    )
  const native = program(true)
  assert.equal(native.match(/textureSampleLevel\(gdfMip,/g)?.length, 1)
  assert.ok(!native.includes('textureLoad(gdfMip'))
  const polyfill = program(false)
  assert.ok(
    polyfill.includes('textureLoad(gdfMip') && !polyfill.includes('textureSampleLevel(gdfMip'),
  )
})

test('the counting program declares no function, constant or variable twice, whatever the lanes (a march block included in two variants)', () => {
  for (const lanes of ['none', 'native', 'polyfill'] as const) {
    const text = reflectionTraceShader(true, false, lanes) as unknown as string
    const names = [
      ...String(text).matchAll(
        /^(?:fn|const|struct|var<[a-z]+(?:,[a-z_]+)?>|var) +([A-Za-z_]\w*)/gm,
      ),
    ].map((m) => m[1])
    const twice = names.filter((n, i) => names.indexOf(n) !== i)
    assert.ok(names.length > 100, 'the declarations are read')
    assert.deepEqual(twice, [], `${lanes}: declared twice`)
  }
})
