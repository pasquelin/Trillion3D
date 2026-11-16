// A module with a name it declares nowhere compiles on no device: a browser would be the
// first to see it (`unresolved value 'uni'` in the cluster decoding proof, which
// decodes through the page geometry and declares no camera). This Node test reads every text the
// engine compiles, and those of the proofs that compile their own, before any browser does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { ENGINE_SHADERS } from './engineShaders.fixture.ts'
import {
  reservedNames,
  strayTemplates,
  topLevelNames,
  unbalanced,
  unresolvedNames,
} from './wgslNames.fixture.ts'
import { PAGE_GEOMETRY_WGSL } from '../../visibility/shader/pageGeometryWgsl.ts'
import { PAGE_BINDING, PAGE_INFO_STRUCT_WGSL } from '../../visibility/shader/pageWgsl.ts'
import { VIS_SHADER } from '../../visibility/shader/visShader.fixture.ts'
import { CLUSTER_DECODING_SHADER } from '../../../../../tests/gpu/cluster/decodingKernel.ts'
import { FLOAT32_MAX } from '../../../../math/src/constants.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'

test('every WGSL text the engine and its proofs compile declares every name it uses', () => {
  const shaders = { ...ENGINE_SHADERS, CLUSTER_DECODING_SHADER }
  const unresolved = Object.entries(shaders)
    .map(([name, code]) => [name, unresolvedNames(code)] as const)
    .filter(([, names]) => names.length)
  assert.deepEqual(Object.fromEntries(unresolved), {})
  // Nor a name WGSL reserves (`'from' is a reserved keyword`, as a march's local named so
  // would be).
  const reserved = Object.entries(shaders)
    .map(([name, code]) => [name, reservedNames(code)] as const)
    .filter(([, names]) => names.length)
  assert.deepEqual(Object.fromEntries(reserved), {})
})

test('every WGSL text the engine and its proofs compile pairs its braces and parentheses', () => {
  // A brace left from an edit closes nothing: the device refuses the whole module.
  const shaders = { ...ENGINE_SHADERS, CLUSTER_DECODING_SHADER }
  const broken = Object.entries(shaders)
    .map(([name, code]) => [name, unbalanced(code)] as const)
    .filter(([, where]) => where)
  assert.deepEqual(Object.fromEntries(broken), {})
  assert.equal(unbalanced('fn f(){} // }\n/* ( */'), '')
  assert.equal(unbalanced('fn f(){}\n}'), "'}' at 9")
  assert.equal(unbalanced('fn f({}'), "'(' open")
})

test('no WGSL text the engine and its proofs compile declares a name twice', () => {
  // A fragment spliced into two others, or a declaration written by a fragment and by its host,
  // is a module a device refuses even when both texts are equal: each fragment is a declaration
  // its hosts list, and the assembler writes it once.
  const shaders = { ...ENGINE_SHADERS, CLUSTER_DECODING_SHADER }
  const twice: string[] = []
  for (const [name, code] of Object.entries(shaders)) {
    const seen = new Set<string>()
    for (const declared of topLevelNames(code)) {
      if (seen.has(declared)) twice.push(`${name}: ${declared}`)
      seen.add(declared)
    }
  }
  assert.deepEqual(twice, [])
})

test('a module-scope name is read outside braces and comments, every declaration of it counted', () => {
  const code = `struct S{x:f32,} // fn gone()
const K=1.0; override N:u32=4u; alias A=vec3f; var<private> p:f32; @group(0) @binding(0) var t:texture_2d<f32>;
fn f(a:f32)->f32{const local=2.0;var v=a;return v*local;}
fn f(a:f32)->f32{return a;}`
  assert.deepEqual(topLevelNames(code), ['S', 'K', 'N', 'A', 'p', 't', 'f', 'f'])
})

test('a reserved word is found as a local, a parameter or a member, never in a comment', () => {
  assert.deepEqual(reservedNames('fn f(pass:u32)->u32{var from=pass;return s.target+from;}'), [
    'from',
    'pass',
    'target',
  ])
  assert.deepEqual(reservedNames('// from the target\n@builtin(position) p:vec4f'), [])
  const blend = ENGINE_SHADERS.BLEND_SHADER
  assert.deepEqual(reservedNames(blend), [])
  assert.deepEqual(reservedNames(blend.replace(/\bclamped\b/g, 'from')), ['from'])
  assert.deepEqual(reservedNames('struct S{diagnostic:f32,}'), ['diagnostic'])
})

/** The call sites that compile a text their caller hands them (the resolve's, the deferred
 *  program's): the texts those callers pass are on the list under their own names. The virtual
 *  shadow map passes compile what their generators build for the session's layout: each
 *  generator's text is on the list for one layout, and every generator they import must be. The
 *  page's compiler compiles the WGSL its module hands it, the native compiler's, which naga
 *  validates in the compiler's own tests (`asset-compiler-rust`). A graph's preview compiles the
 *  program `previewProgram` builds for its node (`engineShaders.preview.fixture.ts`). */
const HANDED_IN = new Set([
  'gpu/core/shaderModule.ts',
  'compiler/wasi/gpuHost.ts',
  'post/materials/postMaterials.ts',
  'post/materials/postMaterialParts.ts',
  'decals/decalGpu.ts',
  'post/materials/postCopy.ts',
  'materials/graph/preview/previewRun.ts',
  'diagnostic/see/screenPass.ts',
  'lighting/bounce/reservoirGather/kernels.ts',
  'gpu/sort/sortKit.ts',
  'gpu/core/computeStages.ts',
  'modules/sky/clouds/generation.ts',
  'modules/sky/clouds/viewPrograms.ts',
  'modules/sky/skyLight/pipelines.ts',
  'lighting/deferred/program.ts',
  'lighting/rectLightAtlas/gpu.ts',
  'lighting/deferred/compositions.ts',
  'lighting/surfaceCache/copy.ts',
  'lighting/surfaceCache/kernel.ts',
  'lighting/surfaceCache/lighting/kernels.ts',
  'lighting/translucency/volumePrograms.ts',
  'post/taa/analysisPipelines.ts',
  'post/taa/historyResolve.ts',
  'lighting/bounce/cache/cacheKernels.ts',
  'lighting/bounce/screen/kernels.ts',
  'lighting/bounce/irradianceField/maps.ts',
  'lighting/ao/pipelines.ts',
  'lighting/ao/horizon/pipelines.ts',
  'lighting/atmosphere/opaqueHaze.ts',
  'lighting/atmosphere/resources.ts',
  'lighting/distanceField/globalPipelines.ts',
  'lighting/shadows/vsm/invalidation/castStale.ts',
  'lighting/shadows/vsm/markingPass.ts',
  'lighting/shadows/vsm/passKit.ts',
  'lighting/shadows/vsm/pageManagementPass.ts',
  'lighting/shadows/vsm/projection/projectionPipelines.ts',
  'lighting/shadows/vsm/render/renderPipes.ts',
  'lighting/shadows/vsm/tessellation/shadowPrograms.ts',
  'particles/gpu/particleStep.ts',
])

test('the list holds the text of every call that compiles a module', () => {
  // A pass added without its text on the list would escape the sweep above without a word.
  const fixture = [
    'engineShaders.fixture.ts',
    'engineShaders.vsm.fixture.ts',
    'engineShaders.compose.fixture.ts',
    'engineShaders.post.fixture.ts',
    'engineShaders.blur.fixture.ts',
    'engineShaders.fog.fixture.ts',
    'engineShaders.wpo.fixture.ts',
    'engineShaders.sky.fixture.ts',
    'engineShaders.lighting.fixture.ts',
    'engineShaders.taa.fixture.ts',
    'engineShaders.surfaceCache.fixture.ts',
    'engineShaders.sceneTrace.fixture.ts',
    'engineShaders.hitLighting.fixture.ts',
    'engineShaders.lightFormat.fixture.ts',
    'engineShaders.hair.fixture.ts',
    'engineShaders.heterogeneousVolumes.fixture.ts',
    'engineShaders.capsuleShadows.fixture.ts',
    'engineShaders.pathTracing.fixture.ts',
    'engineShaders.rectLightAtlas.fixture.ts',
    'engineShaders.manyLights.fixture.ts',
    'engineShaders.screenSpaceTracing.fixture.ts',
    'engineShaders.planarReflection.fixture.ts',
    'engineShaders.customDepth.fixture.ts',
    'engineShaders.postMaterial.fixture.ts',
    'engineShaders.decal.fixture.ts',
    'engineShaders.preview.fixture.ts',
    'engineShaders.skyLightTraced.fixture.ts',
    'engineShaders.particles.fixture.ts',
    'shaderTexts.fixture.ts',
  ]
    .map((name) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8'))
    .join('\n')
  const listed = new Set(
    [...fixture.matchAll(/import\s*\{([^}]*)\}/g)].flatMap((m) => m[1].match(/\w+/g)),
  )
  const source = new URL('../../', import.meta.url)
  const unlisted: string[] = []
  for (const file of readdirSync(source, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts') || /\.(test|fixture)\.ts$/.test(file)) continue
    const text = readFileSync(new URL(file, source), 'utf8')
    if (HANDED_IN.has(file)) {
      // Its texts come from generators: each one it imports from a WGSL module is on the list.
      const generators = [
        ...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[^']*Wgsl\.ts'/g),
      ].flatMap((m) => m[1].match(/\w+(?:Wgsl|_WGSL|Kernels)\b/g) ?? [])
      for (const name of generators) if (!listed.has(name)) unlisted.push(`${file}: ${name}`)
      continue
    }
    const calls =
      /createCheckedShaderModule\(\s*\w+,\s*([^,]+),|createShaderModule\(\{(?:[^{}]|\$\{[^}]*\})*?\bcode:([^}]*)\}/g
    const read = [...text.matchAll(calls)]
    // A call in a form the pattern does not read is reported, never skipped.
    if (read.length !== text.split(/create(?:Checked)?ShaderModule\(/).length - 1)
      unlisted.push(`${file}: a call not read`)
    for (const [, checked, plain] of read) {
      // The blend module's text is built by its own helper (`blendModuleCode`) from listed texts.
      const helper = /^blendModuleCode\(/.test(plain?.trim() ?? '')
      if (file === 'blend/pipelines.ts' && helper) {
        assert.match(text, /return blendShader\(/)
        continue
      }
      const names = (checked ?? plain).match(/\b[A-Za-z_]\w*\b/g) ?? []
      const known = names.filter((name) => listed.has(name))
      const constants = names.filter((name) => /^[A-Z][A-Z0-9_]*$/.test(name))
      if (!known.length || constants.some((name) => !known.includes(name)))
        unlisted.push(`${file}: ${names}`)
    }
  }
  assert.deepEqual(unlisted, [])
})

test('the page geometry reads its buffers alone, never the camera uniform', () => {
  assert.deepEqual(unresolvedNames(wgslModule(PAGE_INFO_STRUCT_WGSL, PAGE_GEOMETRY_WGSL)), [
    'indices',
    'positions',
    'uvs',
  ])
})

test('a camera pass without its camera uniform leaves `uni` unresolved', () => {
  assert.ok(VIS_SHADER.includes(PAGE_BINDING.uniforms))
  assert.deepEqual(unresolvedNames(VIS_SHADER.replace(PAGE_BINDING.uniforms, '')), ['uni'])
})

test('a comment, an attribute, a structure member or a field after a dot is never a name', () => {
  const code = `struct S{uni:f32,}
/** uni.viewport */ // uni
@group(0) @binding(0) var<uniform> s:S;
@compute @workgroup_size(1) fn main(@builtin(global_invocation_id) id:vec3u){let v=s.uni+f32(id.x);}`
  assert.deepEqual(unresolvedNames(code), [])
  assert.deepEqual(unresolvedNames(code.replace('var<uniform> s:S', 'var<uniform> t:S')), ['s'])
})

test('a member type, a case selector, a size attribute and code after a comment are still read', () => {
  assert.deepEqual(unresolvedNames('struct A{x:Gone,} var<private> a:A;'), ['Gone'])
  assert.deepEqual(unresolvedNames('@compute @workgroup_size(SIZE) fn main(){}'), ['SIZE'])
  const choice = 'fn f(v:u32)->u32{switch v {case Gone:{return 1u;} default:{return 0u;}}}'
  assert.deepEqual(unresolvedNames(choice), ['Gone'])
  assert.deepEqual(unresolvedNames('// a/*b\nfn f()->u32{return gone;}\n/* c */'), ['gone'])
})

test('no WGSL text the engine and its proofs compile holds a comparison a device reads as a template list', () => {
  // `select(a>0.0,b<0.0,c>0.5)`: WGSL closes the `<` after the name `b` at the first `>` at its
  // depth of brackets and the device refuses the module ("parsed as template list"), as the
  // contact shadows' wavefront kernel was; parentheses about the comparison give it up.
  const shaders = { ...ENGINE_SHADERS, CLUSTER_DECODING_SHADER }
  const stray = Object.entries(shaders)
    .map(([name, code]) => [name, strayTemplates(code)] as const)
    .filter(([, names]) => names.length)
  assert.deepEqual(Object.fromEntries(stray), {})
  assert.deepEqual(strayTemplates('fn f(){let c=select(a>0.0,b<0.0,d>0.5);}'), ['b'])
  const sound =
    'var<private> v:array<vec2<f32>,4>;fn f(p:ptr<function,array<u32,4>>){let c=select(a>0.0,(b<0.0),d>0.5);let k=a<b&&c>d;let m=x[i<j]>y;}'
  assert.deepEqual(strayTemplates(sound), [])
})

test('every float literal of the engine WGSL is a finite f32: a compiler refuses one past its greatest value', () => {
  // WGSL keeps a decimal literal only when it lies within f32's finite range: 3.40282347e38 is
  // past 3.4028234663852886e38 and makes the device refuse the whole module.
  const literal = /(?<![\w.])(\d+\.\d*(?:e[+-]?\d+)?|\d+e[+-]?\d+)f?(?![\w.])/gi
  const past: string[] = []
  for (const [name, code] of Object.entries(ENGINE_SHADERS))
    for (const [, text] of code.matchAll(literal))
      if (Math.abs(Number(text)) > FLOAT32_MAX) past.push(`${name}: ${text}`)
  assert.deepEqual(past, [])
})

test('the clouds of a scene with no air read the distant sky light from the sky light, those over an air from its haze', () => {
  const overAir = ENGINE_SHADERS.CLOUD_TRACE_SCENE,
    noAir = ENGINE_SHADERS.CLOUD_TRACE_AIRLESS
  assert.match(overAir, /fn cloudDistantSky\(\)->vec3f\{return directLights\.atmosphereView\[/)
  assert.ok(!overAir.includes('skyHarmonic'), 'the haze program binds no harmonics')
  // The harmonics' mean is the first terms' read at the origin: the one text the fog reads too.
  assert.match(
    noAir,
    /fn cloudDistantSky\(\)->vec3f\{return skyHarmonicsSimple\(vec3f\(0\.0\)\);\}/,
  )
  assert.equal(noAir.match(/fn skyHarmonicsSimple\(/g)?.length, 1)
  assert.ok(
    !noAir.includes('cloudDistantSky()->vec3f{return directLights'),
    'and none reads the air’s mean sky',
  )
  assert.match(noAir, /@group\(2\) @binding\(7\) var<uniform> skyHarmonics/)
})
