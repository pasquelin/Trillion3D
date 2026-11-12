// The transparent programs' graph code: present only where an item wears a graph, one blend surface per module,
// and the item flags a per-pixel shading model makes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendVertexWgsl } from './vertexWgsl.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { blendShader } from './shader.ts'
import { transmitWgsl } from './transmission/transmitWgsl.ts'
import { blendFrontShader } from './frontStageWgsl.ts'
import { GRAPH_SHADING_MODELS } from '../../../sdk-core/src/world/material/graph/outputs.ts'
import { PIXEL_MODEL } from '../materials/surface/pixelModel.ts'
import { LIGHTLESS_MODEL } from '../materials/surface/translucencyLighting.ts'
import { FLAG_LIT } from '../visibility/types.ts'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { modelProgram, translucentProgram } from './programText.fixture.ts'
import { blendGraphs } from './graphWgsl.ts'

test('a blend module holds the code of a graph only where an item wears one', () => {
  const plain = blendShader({})
  assert.doesNotMatch(plain, /BlendGraph|blendGraphEval|derivative_uniformity/)
  assert.doesNotMatch(wgslModule(blendVertexWgsl(true)), /m\.graph/)
  const program = translucentProgram()
  const text = blendShader({}, { graphs: [program] })
  // The program's own functions, the switch that picks them by the id its values carry, and the
  // derivatives they take among the quad's: each said where it is taken, the module's other
  // functions keeping the uniformity check.
  assert.doesNotMatch(text, /^diagnostic\(off,/m)
  assert.match(text, /@diagnostic\(off,derivative_uniformity\) fn blendGraphEval\(in:VSOut\)/)
  assert.match(text, /@diagnostic\(off,derivative_uniformity\) fn blendGraph_\w+\(in:VSOut/)
  assert.match(text, new RegExp(`case ${program.id}u:\\{return blendGraph_\\w+\\(in,first\\);\\}`))
  // Evaluated once, with the fragment's screen derivatives, before any of its tests.
  assert.match(
    text,
    /fn blendGrads\(in:VSOut\)->BlendGrads\{let unitNormal=unitOrZero\(in\.normal\.xyz\);return BlendGrads\(dpdx\(in\.uv\.xy\)[^]*,blendGraphEval\(in\)\);\}/,
  )
  assert.match(
    text,
    /fn blendBase\(in:VSOut,g:BlendGrads\)->vec4f\{if\(g\.graph\.id!=0u\)\{return vec4f\(g\.graph\.rgb,g\.graph\.opacity\);\}/,
  )
  // Its textures' footprints come from the contexts beside, which the screen derivatives give.
  assert.match(text, /mgNeighbour\[0\]\.uvs=array<vec2f,8>\(in\.uv\.xy\+dpdx\(in\.uv\.xy\)/)
  // Its two clocks are the view's: the world's time, and the wall clock, which a pause leaves running.
  assert.match(text, /ctx\.time=uni\.time;ctx\.realTime=uni\.realTime;/)
})

test("the block of a module's graphs is named by its programs' ids, one a text: two programs of one hash are two blocks", () => {
  const program = translucentProgram()
  // Another program whose text hashes alike: what two texts sharing a word would be.
  const twin = { ...program, id: program.id + 1 }
  const [a, b] = [blendGraphs([program], true), blendGraphs([twin], true)]
  assert.notEqual(a.decl.text, b.decl.text, 'the switch picks each by its id')
  assert.notEqual(a.decl.name, b.decl.name)
  assert.equal(blendGraphs([program], true).decl.name, a.decl.name, 'one set, one name')
})

test('the stages of one module list one blend surface, with the graphs or without', () => {
  const programs = [translucentProgram()]
  // A conflict between the stages' own copies of the surface would be refused by the assembler.
  const code = blendShader({}, { stage: transmitWgsl({}, false, programs), graphs: programs })
  assert.equal(code.match(/fn blendGrads\(/g)?.length, 1)
  assert.equal(code.match(/struct BlendGraph\{/g)?.length, 1)
  const front = blendFrontShader(1, undefined, programs)
  assert.equal(front.match(/fn blendGraphEval\(/g)?.length, 1)
  assert.doesNotMatch(blendFrontShader(1), /blendGraphEval/)
})

test('a graph that picks its shading model per pixel gives the blend fragment and the front stage the item flags that model makes', () => {
  const program = modelProgram(GRAPH_SHADING_MODELS.hair)
  const text = blendShader({}, { graphs: [program] })
  assert.match(text, /out\.model=i32\(round\(mgShadingModel\w*\(ctx,g\)\)\);out\.flags\|=64u;/)
  assert.match(
    text,
    /if\(out\.model==0\)\{out\.rgb=[^;]*;out\.emissive=vec3f\(0\.0\);out\.metal=0\.0;out\.ao=1\.0;\}/,
  )
  assert.match(text, /let flags=blendGraphFlags\(in\.ids\.y,g\.graph\);/)
  assert.match(
    blendFrontShader(1, undefined, [program]),
    /frontReflects\(blendGraphFlags\(in\.ids\.y,g\.graph\),own\)/,
  )
  // A module whose graphs pick none keeps the item's flags whole, and the blend without graphs reads its own.
  const plain = blendShader({}, { graphs: [translucentProgram()] })
  assert.match(plain, /fn blendGraphFlags\(flags:u32,g:BlendGraph\)->u32\{return flags;\}/)
  assert.match(blendShader({}), /let flags=in\.ids\.y;/)
})

test('the flags a per-pixel shading model makes follow the rules of the record’s: unlit unlit, the hair reflects nothing, the volume lights the default lit and the thin subsurface alone', () => {
  const run = (model: number, flags: number) =>
    shaderRun<{ blendGraphFlags: (flags: number, g: object) => number }>(
      blendShader({}, { graphs: [modelProgram(model)] }),
      ['blendGraphFlags'],
      {},
    ).blendGraphFlags(flags, { flags: 64, model })
  const LIT = FLAG_LIT
  const pixel = (flags: number) => (flags >>> 25) & 15
  const lane = (flags: number) => (flags >>> 17) & 7
  const base = (LIT | (3 << 25)) >>> 0 // lit, a stale pixel model number in its bits
  assert.equal(run(GRAPH_SHADING_MODELS.unlit, base) & LIT, 0)
  assert.equal(pixel(run(GRAPH_SHADING_MODELS.hair, base)), PIXEL_MODEL.hair)
  assert.equal(
    pixel(run(GRAPH_SHADING_MODELS.defaultLit, base)),
    0,
    'the default clears the stale number',
  )
  assert.equal(pixel(run(GRAPH_SHADING_MODELS.subsurface, base)), PIXEL_MODEL.subsurface)
  for (const [name, model] of Object.entries(GRAPH_SHADING_MODELS)) {
    const lit =
      model === GRAPH_SHADING_MODELS.defaultLit || model === GRAPH_SHADING_MODELS.subsurface
    if (model === GRAPH_SHADING_MODELS.unlit) continue
    assert.equal(
      lane(run(model, base)) === LIGHTLESS_MODEL,
      !lit,
      `${name}: lightless lane unless the volume lights it`,
    )
    // A model the volume lights brings the record's lightless lane back to the standard one; the others keep it.
    assert.equal(
      lane(run(model, base | (LIGHTLESS_MODEL << 17))),
      lit ? 0 : LIGHTLESS_MODEL,
      `${name}: the lightless lane follows the pixel's model`,
    )
    // A surface of another model keeps its lane.
    assert.equal(
      lane(run(model, base | (6 << 17))),
      6,
      `${name}: the shadow catcher keeps its lane`,
    )
  }
})
