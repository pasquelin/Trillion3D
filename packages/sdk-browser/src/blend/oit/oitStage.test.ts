// The blend module's stage that collects the sorted translucency and its combinations, as text, and the debug depth.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendShader } from '../shader.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { oitSceneDepth } from './oitCodec.ts'
import {
  oitHeadWords,
  oitPoolWords,
  OIT_GLOBAL_WORDS,
  OIT_HEADER_SPILL_LIGHT,
  OIT_PARAMS,
} from './oitLayout.ts'
import { oitCollectWgsl, OIT_PACK_WGSL } from './oitWgsl.ts'
import {
  OIT_COMBINE_DUAL_WGSL,
  OIT_COMBINE_WGSL,
} from '../../modules/sortedTranslucency/kit.fixture.ts'
import { opticsProjection } from '../../../../sdk-core/src/world/camera/referenceProjection.ts'
import { walkProgram } from './oit.fixture.ts'

test('the blend module holds the stage that collects only when asked', () => {
  assert.ok(!blendShader({}).includes('fsBlendOit'))
  const sorted = blendShader({}, { oit: true })
  assert.ok(sorted.includes('fn fsBlendOit('))
  assert.ok(sorted.includes('@group(2) @binding(0) var<storage,read_write> oit:array<atomic<u32>>'))
  assert.ok(sorted.includes('@group(2) @binding(1) var<uniform> oitParams:OitParams'))
  assert.ok(!OIT_COMBINE_WGSL.includes('atomic'))
  assert.ok(
    sorted.includes('@group(2) @binding(3) var<storage,read_write> oitB:array<atomic<u32>>'),
  )
  // No lock, no wait, no loop: the fragments append, and the spill of a fragment past the list is summed by atomic adds that commute.
  assert.ok(!sorted.includes('atomicCompareExchangeWeak(') && !sorted.includes('atomicMax('))
  assert.ok(sorted.includes('if(node>=oitParams.nodes){oitSpill(header,f,key);return;}'))
  assert.ok(!sorted.includes('hizOpaqueDepth(vec2i(pixel))'))
})

test('the fragments are kept in slots then a pool, sorted by key in the combination, with no sum of an overflow', () => {
  const sorted = blendShader({}, { oit: true })
  // Every fragment is kept whatever the method: no room check, no method in the buffer's parameters.
  assert.ok(!sorted.includes('oitParams.method') && !OIT_COMBINE_WGSL.includes('oitParams.method'))
  assert.ok(!('method' in OIT_PARAMS.at))
  // The first fragments of a pixel take the slots it owns; the others a node of the pool; no unweighted sum of what the pool has no node for.
  assert.ok(sorted.includes('fn oitAdd(pixel:vec2u,f:OitFrag,key:vec2u)'))
  assert.ok(sorted.includes('if(arrived<oitParams.samples){frag=oitSlotRef(pix,arrived);}'))
  assert.ok(sorted.includes('if(arrived>=256u){oitSpill(header,f,key);return;}'))
  assert.ok(sorted.includes('oitPut(frag,3u,key.x);'))
  assert.ok(sorted.includes('oitPut(frag,4u,key.y);'))
  for (const gone of ['oitOverflow', 'oitAddWide', 'oitFixedLight', 'oitFixedLog', 'oitWide'])
    assert.ok(!sorted.includes(gone) && !OIT_COMBINE_WGSL.includes(gone), gone)
  // The key is the primitive's place in the paint order, whole, in the stage's fourth word, and the triangle's rank from the first.
  assert.ok(sorted.includes('oitAdd(pixel,f,vec2u(in.words.w,in.words.x&65535u))'))
  assert.match(sorted, /@location\(7\) @interpolate\(flat\) words:vec4u/)
  assert.ok(sorted.includes('out.words.w=(vertexIndex>>uni.vertexShift)+instance;'))
  // A program that does not sort per pixel has no fourth word: its layers' motion pass takes each
  // point's place in the last image from the vertex stage (`vsMoved`), not an item's rank.
  assert.match(blendShader({}), /@location\(7\) @interpolate\(flat\) words:vec3u/)
  assert.ok(!blendShader({}).includes('out.words.w'))
  // Additive layers let one minus their opacity through, as the others do.
  assert.ok(sorted.includes('f.trans=vec3f(1.0-alpha);'))
  // The combination walks the list once (no link written back), resets the words it read, replaces the alpha.
  assert.ok(OIT_COMBINE_WGSL.includes('oitWalk(header,arrived,samples);'))
  assert.ok(!OIT_COMBINE_WGSL.includes('oit[at+4u]=node'))
  assert.ok(OIT_COMBINE_WGSL.includes('for(var i=0u;i<9u;i++){oit[header+i]=0u;}'))
  assert.ok(!OIT_COMBINE_WGSL.includes('3.0e38'))
  // One hold on a light for the packing.
  assert.ok(sorted.includes('fn oitPack(c:vec3f)->u32{return packLight(oitClean(c));}'))
})

test('a fragment that covers no sample adds nothing, and no backtick is in the programs', () => {
  const sorted = blendShader({}, { oit: true })
  // A helper invocation's stores and atomics are none in WGSL: the stage spends no sample mask, which
  // would be its seventeenth inter-stage variable with two extras (`interStage.test.ts`).
  assert.ok(
    sorted.includes(
      '@fragment fn fsBlendOit(in:VSOut,@builtin(front_facing) front:bool)->BlendOut{',
    ),
  )
  assert.ok(
    sorted.includes('if(alpha>OIT_OPACITY_THRESHOLD&&in.position.z>=oitSceneDepth(pixel)){'),
  )
  // The spill is summed by atomic adds, six sums and a flag word; nothing is stored whole, so nothing depends on the order.
  assert.equal(sorted.split('atomicAdd(&oit[header+word],step)').length - 1, 1)
  assert.equal(sorted.split('oitSpillAdd(header,').length - 1, 6)
  // The stage's own text (from its address helpers on), the pack and the walk, the combinations: a backtick in a WGSL string ends its template.
  assert.ok(sorted.includes('const OIT_POOL_BIT'))
  assert.ok(
    !sorted
      .slice(
        sorted.indexOf('const OIT_POOL_BIT'),
        sorted.indexOf('return BlendOut(vec4f(0.0),o.request'),
      )
      .includes('`'),
  )
  assert.ok(!wgslModule(OIT_PACK_WGSL).includes('`') && !walkProgram.includes('`'))
  assert.ok(!OIT_COMBINE_WGSL.includes('`') && !OIT_COMBINE_DUAL_WGSL.includes('`'))
})

test('the combination is one dual-source draw, or a multiply then an add, with the same walk', () => {
  assert.ok(OIT_COMBINE_DUAL_WGSL.includes('enable dual_source_blending;'))
  assert.ok(OIT_COMBINE_DUAL_WGSL.includes('@blend_src(1) factor:vec4f'))
  assert.ok(
    OIT_COMBINE_DUAL_WGSL.includes('OitDual(vec4f(oitSum,oitAlpha()),vec4f(oitThrough,0.0))'),
  )
  assert.ok(
    !OIT_COMBINE_WGSL.includes('dual_source_blending') && !OIT_COMBINE_WGSL.includes('blend_src'),
  )
  // The multiply draw does not reset the header the add draw reads; the per-channel transmittance multiplies the target.
  assert.ok(
    OIT_COMBINE_WGSL.includes('fn oitScale(') &&
      OIT_COMBINE_WGSL.includes('oitResolve(position,false)'),
  )
  assert.ok(OIT_COMBINE_WGSL.includes('return vec4f(oitThrough,1.0);'))
  // The second draw reads what the first left in the pixel's first slot, and resets the header.
  assert.ok(OIT_COMBINE_WGSL.includes('fn oitLight(') && !OIT_COMBINE_WGSL.includes('fn oitAdd('))
  assert.equal(OIT_COMBINE_WGSL.split('oitWalk(header,arrived,samples);').length - 1, 1)
  assert.ok(OIT_COMBINE_WGSL.includes('oitReset(header);\n return shown;'))
  assert.ok(OIT_COMBINE_WGSL.includes('saturate(dot(oitThrough,vec3f(1.0/3.0)))'))
})

test('the debug figures hold a depth a scene depth can be made of: none is infinite', () => {
  assert.ok(!OIT_COMBINE_WGSL.includes('3.0e38'))
  const projection = new Float64Array(16)
  opticsProjection(projection, 50, 1.5, 0.1, 2000, 1, null)
  assert.ok(Number.isFinite(oitSceneDepth(projection, 1e-30)))
})

test('the debug depth is the distance in centimetres of the normalized depth', () => {
  const projection = new Float64Array(16)
  opticsProjection(projection, 50, 1.5, 0.1, 2000, 1, null)
  // Reversed depth, infinite far plane: a point at 2 metres lies at 0.1 / 2.
  assert.ok(Math.abs(oitSceneDepth(projection, 0.1 / 2) - 200) < 1e-6)
  assert.ok(Math.abs(oitSceneDepth(projection, 0.1 / 40) - 4000) < 1e-6)
})

test('the global node count is tested before it is taken, so it never runs past the pool', () => {
  const sorted = blendShader({}, { oit: true })
  const test = 'if(atomicLoad(&oit[0])>=oitParams.nodes){oitSpill(header,f,key);return;}'
  const take = 'let node=atomicAdd(&oit[0],1u);'
  assert.ok(sorted.includes(test) && sorted.includes(take))
  assert.ok(sorted.indexOf(test) < sorted.indexOf(take))
  // The spill sums wrap-detect: a flag when an add wraps the word.
  assert.ok(sorted.includes('if(old+step<old){atomicOr(&oit[header+8u],1u<<bit);}'))
  // The shipped path run on a pixel with a pool of eight nodes: the count stops at the pool, the fragments past it are all in the spill, none lost.
  const nodes = 8
  const samples = 1
  const arrived = 100
  const head = new Uint32Array(oitHeadWords(1, samples))
  const pool = new Uint32Array(oitPoolWords(1, samples, samples, nodes))
  const w = shaderRun<{ oitAdd: (pixel: number[], f: unknown, key: number[]) => void }>(
    wgslModule(oitCollectWgsl({ entry: '' })),
    ['oitAdd'],
    {
      oit: head,
      oitB: pool,
      oitParams: { pitch: 1, samples, threshold: 0.05, pixels: 1, nodes, cursor: 0, low: samples },
    },
  )
  for (let i = 0; i < arrived; i++)
    w.oitAdd([0, 0], { colour: [0.5, 0.5, 0.5], depth: -0.5, trans: [0.5, 0.5, 0.5] }, [i + 1, 0])
  const header = OIT_GLOBAL_WORDS
  assert.equal(head[0], nodes)
  assert.equal(head[header + 1], arrived)
  // One in a slot, eight in nodes, the others summed: each adds a light of 0.5 (128 units) to the first sum.
  assert.equal(head[header + OIT_HEADER_SPILL_LIGHT], (arrived - samples - nodes) * 128)
})
