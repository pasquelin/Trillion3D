// The shading model the blend programs carry to the fragments: the item flags it makes, what the front pass
// reflects, the diagnostic view's code beside the pixel model, a graph's negative model and the sky flag.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PIXEL_MODEL,
  PIXEL_MODEL_MASK,
  PIXEL_MODEL_SHIFT,
  shadingReflects,
} from '../materials/surface/pixelModel.ts'
import {
  SHADING_MODEL_MODEL_SHIFT,
  SURFACE_MODEL,
  TRANSLUCENCY_LIGHTING_FLAG_HIGH,
  TRANSLUCENCY_LIGHTING_FLAG_LOW,
} from '../materials/surface/surfaceModelWord.ts'
import { shadingModelCode } from '../materials/surface/shadingModelCode.ts'
import { writeMaterialRecord, type MaterialSurface } from '../materials/table/materialRecord.ts'
import {
  MATERIAL_FLAG,
  MATERIAL_RECORD,
  MATERIAL_RECORD_WORDS,
} from '../materials/table/materialLayout.ts'
import {
  GRAPH_SHADING_MODELS,
  WATER_OUTPUTS,
} from '../../../sdk-core/src/world/material/graph/outputs.ts'
import type { SurfaceProgram } from '../materials/graph/surfaceProgram.ts'
import { GRAPH_FLAG } from './graphWgsl.ts'
import { blendShader } from './shader.ts'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { blendVertexWgsl } from './vertexWgsl.ts'
import { DIAGNOSTIC_VIEWS } from '../visibility/shader/shadeMode.ts'
import {
  DIAGNOSTIC_CODE_MASK,
  DIAGNOSTIC_CODE_SHIFT,
  FLAG_DIAGNOSTIC_VIEW,
  FLAG_LIT,
} from '../visibility/types.ts'
import { blendFrontLit, blendReflects, blendFrontShader, ownLayerText } from './frontStageWgsl.ts'

test('the vertex stage carries the shading model to the fragments: the unlit one clears the lit flag, a hair reflects nothing', () => {
  for (const code of [blendShader({}), blendShader({}, { translucencyVolume: true })]) {
    assert.match(
      code,
      /fn blendShadingFlags\(flags:u32,model:u32\)->u32\{return shadingFlagsOfNumber\(flags,shadingNumberOfModel\(model\)\);\}/,
    )
    assert.match(
      code,
      /fn shadingFlagsOfNumber\(flags:u32,number:u32\)->u32\{\n if\(number==0u\)\{return flags&~\d+u;\}\n if\(isPixelModel\(number\)\)\{return flags\|pixelModelFlag\(number\);\}/,
    )
    assert.match(code, /fn blendMedium\(flags:u32\)->bool\{return translucencyMedium\(flags\);\}/)
    assert.match(
      code,
      /fn blendUnreflecting\(flags:u32\)->bool\{return pixelModelOf\(flags\)==7u\|\|blendMedium\(flags\);\}/,
    )
    // The volume's single band is the non-directional mode's alone; every other mode, a medium included, reads the two bands with the normal.
    assert.match(code, /translucentGiSingle=translucencyLightingOf\(flags\)==TL_NON_DIRECTIONAL;/)
    assert.doesNotMatch(code, /translucentGiSingle=blendMedium/)
    assert.match(code, /forwardIndirect\([^\n]*,s\.ao,!blendUnreflecting\(flags\)\)/)
  }
})

test('the front pass writes a reflecting surface exactly where the blend fragment reads the front’s radiance: lit, physical, not a hair, not unlit', () => {
  const shadings = [undefined, ...Object.values(PIXEL_MODEL), GRAPH_SHADING_MODELS.unlit]
  for (const lit of [true, false])
    for (const model of [SURFACE_MODEL.standard, SURFACE_MODEL.diffuse, SURFACE_MODEL.shadow])
      for (const shadingModel of shadings) {
        const oracle =
          lit &&
          model === SURFACE_MODEL.standard &&
          shadingModel !== PIXEL_MODEL.hair &&
          shadingModel !== GRAPH_SHADING_MODELS.unlit
        assert.equal(
          blendReflects({ lit, model, shadingModel, translucencyLighting: 'forward' }),
          oracle,
          JSON.stringify({ lit, model, shadingModel }),
        )
      }
  assert.equal(shadingReflects(PIXEL_MODEL.hair), false)
  // A medium reflects nothing, whatever the volume the blend programs read and whatever the blend mode.
  const medium = {
    lit: true,
    model: SURFACE_MODEL.standard,
    translucencyLighting: 'volumetric' as const,
  }
  assert.equal(blendReflects(medium), false)
  assert.equal(
    blendReflects({ ...medium, translucencyLighting: 'volumetricNonDirectional' }),
    false,
  )
  assert.equal(blendReflects({ ...medium, translucencyLighting: 'volume' }), true)
  assert.match(blendFrontShader(1), /&&\(own\|\|!translucencyMedium\(flags\)\)/)
  // The WGSL twin reads the same three facts: the lit flag (unlit clears it), the model lane and the hair's pixel model.
  const front = blendFrontShader(1)
  assert.match(
    front,
    /fn frontReflects\(flags:u32,own:bool\)->bool\{return blendLit\(flags\)&&surfaceReflects\(modelFlag\(flags\)\|pixelModelFlag\(pixelModelOf\(flags\)\)\)&&\(own\|\|!translucencyMedium\(flags\)\);\}/,
  )
  assert.match(
    front,
    new RegExp(
      `fn surfaceReflects\\(flags:u32\\)->bool\\{return \\(flags&7u\\)==2u&&pixelModelOf\\(flags\\)!=${PIXEL_MODEL.hair}u;\\}`,
    ),
  )
})

test('a layer its own stage lights — a transmissive one, the single-layer water — is written reflecting whatever lighting mode it names, as its stage reflects it', () => {
  // The mode a material made in code names by default: a medium with no direction.
  const medium = {
    lit: true,
    model: SURFACE_MODEL.standard,
    translucencyLighting: 'volumetricNonDirectional' as const,
  }
  assert.equal(blendReflects(medium), false)
  assert.equal(blendFrontLit(medium), false)
  for (const own of [{ transmission: 0.5 }, { water: true }]) {
    assert.equal(blendReflects({ ...medium, ...own }), true, JSON.stringify(own))
    assert.equal(blendFrontLit({ ...medium, ...own }), true, JSON.stringify(own))
  }
  // The WGSL twins, run on the flags of a lit item of the physical model in that mode: written where its own stage lights it alone.
  const flags =
    (FLAG_LIT | (1 << TRANSLUCENCY_LIGHTING_FLAG_LOW) | (1 << TRANSLUCENCY_LIGHTING_FLAG_HIGH)) >>>
    0
  const run = shaderRun<{
    frontReflects: (flags: number, own: boolean) => boolean
    frontLit: (flags: number, own: boolean) => boolean
  }>(blendFrontShader(3), ['frontReflects', 'frontLit'], {})
  for (const own of [false, true]) {
    assert.equal(run.frontReflects(flags, own), own, `reflects, own ${own}`)
    assert.equal(run.frontLit(flags, own), own, `lit, own ${own}`)
  }
  // A thin layer is its own, the water too where a program of the module wires its outputs (`waterOf`), and the stage hands the
  // test its answer.
  const water = { compiled: { functions: { [WATER_OUTPUTS[0]]: {} } } } as unknown as SurfaceProgram
  assert.equal(ownLayerText([]), 'thin')
  assert.equal(ownLayerText([water]), `thin||(g.graph.flags&${GRAPH_FLAG.water}u)!=0u`)
  const front = blendFrontShader(1)
  assert.match(front, /let own=thin;\n let covers=own\|\|blendAlpha\(in,base\)>=/)
  assert.match(front, /let reflects=frontReflects\(in\.ids\.y,own\);/)
  assert.match(blendFrontShader(3), /let reflects=frontLit\(in\.ids\.y,own\);/)
})

test('the pixel model number rides the bits of the diagnostic view code, and the vertex stage keeps the view code out of the item flags', () => {
  assert.equal(PIXEL_MODEL_SHIFT, DIAGNOSTIC_CODE_SHIFT)
  assert.equal(PIXEL_MODEL_MASK, DIAGNOSTIC_CODE_MASK)
  const mask = Number(
    /let flags=\(it\.flags&\d+u\)\|\(uni\.viewFlags&(\d+)u\);/.exec(
      wgslModule(blendVertexWgsl(false)),
    )![1],
  )
  // The view's flags the item takes: every bit but exactly the pixel model's.
  assert.equal(mask, ~(PIXEL_MODEL_MASK << PIXEL_MODEL_SHIFT) >>> 0)
})

test('a hair material under a diagnostic view keeps its pixel model and the view its own code: they no longer share the item’s flags', () => {
  const code = blendShader({})
  const run = shaderRun<{
    blendShadingFlags: (flags: number, model: number) => number
    blendDiagnosticCode: (flags: number) => number
    pixelModelOf: (flags: number) => number
  }>(code, ['blendShadingFlags', 'blendDiagnosticCode', 'pixelModelOf'], {})
  // The vertex stage hands the fragment its item's flags beside the pass's, minus the pass's view code.
  const mask = Number(
    /let flags=\(it\.flags&\d+u\)\|\(uni\.viewFlags&(\d+)u\);/.exec(
      wgslModule(blendVertexWgsl(false)),
    )![1],
  )
  const hairModel = (shadingModelCode(PIXEL_MODEL.hair) << SHADING_MODEL_MODEL_SHIFT) >>> 0
  for (const [name, { code: view }] of Object.entries(DIAGNOSTIC_VIEWS)) {
    const viewFlags = (FLAG_DIAGNOSTIC_VIEW | (view << DIAGNOSTIC_CODE_SHIFT)) >>> 0
    const item = run.blendShadingFlags(0, hairModel)
    const flags = (item | (viewFlags & mask)) >>> 0
    assert.equal(run.pixelModelOf(flags), PIXEL_MODEL.hair, `${name}: the hair stays a hair`)
    assert.equal(run.blendDiagnosticCode(viewFlags), view, `${name}: the view keeps its code`)
    assert.notEqual(flags & FLAG_DIAGNOSTIC_VIEW, 0, `${name}: the item knows a view is shown`)
  }
  assert.match(code, /let mode=blendDiagnosticCode\(uni\.viewFlags\);/)
})

test('a graph that wires a negative shading model number is lit as the default model, not left lightless', async () => {
  const { blendGraphFlagsWgsl } = await import('./graphFlagsWgsl.ts')
  const text = blendGraphFlagsWgsl(64)
  assert.match(
    text,
    new RegExp(
      `let number=select\\(${GRAPH_SHADING_MODELS.defaultLit}u,u32\\(g\\.model\\),g\\.model>=0\\);`,
    ),
  )
})

test('a sky material sets the sky flag of its record', () => {
  const record = new Uint32Array(MATERIAL_RECORD_WORDS)
  const flagsOf = (sky: boolean) => {
    writeMaterialRecord(
      record,
      0,
      {
        baseColor: [1, 1, 1],
        emissive: [0, 0, 0],
        attenuationColor: [1, 1, 1],
        transparent: true,
        alphaTest: 0,
        sky,
      } as unknown as MaterialSurface,
      { mapLayer: new Map(), dataLayer: new Map() } as never,
      0,
    )
    return record[MATERIAL_RECORD.at.flags]
  }
  assert.equal(flagsOf(true) & MATERIAL_FLAG.sky, MATERIAL_FLAG.sky)
  assert.equal(flagsOf(false) & MATERIAL_FLAG.sky, 0)
})
