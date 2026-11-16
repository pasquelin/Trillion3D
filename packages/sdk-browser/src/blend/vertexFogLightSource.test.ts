// Where a blended layer is lit from: the light source of every combination of mode, blending, shading model,
// surface model and kind, against an oracle and against the programs' text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendLightSource, blendLightingOf } from '../materials/surface/blendLightSource.ts'
import { BLEND_MODES } from '../materials/surface/materialBlending.ts'
import { PIXEL_MODEL } from '../materials/surface/pixelModel.ts'
import { SURFACE_MODEL, SURFACE_MODEL_MASK } from '../materials/surface/surfaceModelWord.ts'
import {
  LIGHTLESS_MODEL,
  TRANSLUCENCY_LIGHTING_CODE,
} from '../materials/surface/translucencyLighting.ts'
import { shadingModelCode } from '../materials/surface/shadingModelCode.ts'
import { writeMaterialRecord, type MaterialSurface } from '../materials/table/materialRecord.ts'
import { MATERIAL_RECORD, MATERIAL_RECORD_WORDS } from '../materials/table/materialLayout.ts'
import { GRAPH_SHADING_MODELS } from '../../../sdk-core/src/world/material/graph/outputs.ts'
import { blendShader } from './shader.ts'

// The oracle of where a blended layer is lit from, one rule a line: a stage of its own for the water and a transmissive layer; nothing for
// an unlit surface (no light, no bounce, no reflection); the declared lights for the forward mode (`usf:1391`,
// `TRANSLUCENCY_LIGHTING_SURFACE_FORWARDSHADING`) and for the shadow catcher; the volume for a default-lit or thin-subsurface layer of
// a translucent or additive blend in a volume mode (`usf:1611`, `usf:1401`); nothing for the others.
const expectedSource = (
  mode: string,
  blending: string,
  shading: number | undefined,
  model: number,
  f: { lit: boolean; water: boolean; transmissive: boolean },
) => {
  if (f.water || f.transmissive) return 'own'
  if (!f.lit || shading === GRAPH_SHADING_MODELS.unlit) return 'none'
  if (model === SURFACE_MODEL.shadow || mode === 'forward') return 'forward'
  const lit = shading === undefined || shading === PIXEL_MODEL.subsurface
  return lit && (blending === 'normal' || blending === 'additive') ? 'volume' : 'none'
}

test('the light source of a blended layer, every combination of mode, blending, shading model, surface model and kind', () => {
  assert.deepEqual(Object.keys(TRANSLUCENCY_LIGHTING_CODE).sort(), [
    'forward',
    'volume',
    'volumetric',
    'volumetricNonDirectional',
  ])
  const shadings = [
    undefined,
    PIXEL_MODEL.subsurface,
    PIXEL_MODEL.skin,
    PIXEL_MODEL.profile,
    PIXEL_MODEL.eye,
    PIXEL_MODEL.hair,
    GRAPH_SHADING_MODELS.unlit,
  ]
  const record = new Uint32Array(MATERIAL_RECORD_WORDS),
    noLayers = { mapLayer: new Map(), dataLayer: new Map() }
  const text = /fn blendLightsOf[\s\S]*?\n}\n/.exec(
    blendShader({}, { translucentLightVolume: true }),
  )![0]
  // The code the model word names the unlit shading model by, as the fragment's test reads it.
  const unlitCode = Number(/fn shadingUnlitOfModel[^\n]*==(\d+)u/.exec(blendShader({}))![1])
  assert.equal(unlitCode, shadingModelCode(GRAPH_SHADING_MODELS.unlit))
  const volumeRanks = new Set(
    [...text.matchAll(/BLEND_MODE==(\d+)u/g)].map(([, rank]) => Number(rank)),
  )
  assert.deepEqual([...volumeRanks].sort(), [
    BLEND_MODES.indexOf('normal'),
    BLEND_MODES.indexOf('additive'),
  ])
  for (const mode of Object.keys(TRANSLUCENCY_LIGHTING_CODE))
    for (const blending of BLEND_MODES)
      for (const shading of shadings)
        for (const model of [SURFACE_MODEL.standard, SURFACE_MODEL.shadow])
          for (const lit of [true, false])
            for (const [water, transmissive] of [
              [false, false],
              [true, false],
              [false, true],
            ]) {
              const flags = { lit, water, transmissive }
              const got = blendLightSource(
                mode,
                blending,
                shading,
                model,
                lit,
                water || transmissive,
              )
              // The lighting program that draws it follows the table: forward and the own stages the forward one, the volume's its own,
              // and a layer nothing lights is unlit where its lit path is closed (`wgslLit`), else lightless.
              const program = blendLightingOf({
                surface: {
                  translucencyLighting: mode,
                  blending,
                  shadingModel: shading,
                  model,
                  lit,
                  water,
                },
                transmissive,
              } as never)
              const closed =
                !lit || shadingModelCode(shading) === shadingModelCode(GRAPH_SHADING_MODELS.unlit)
              assert.equal(
                program,
                got === 'volume'
                  ? 'volume'
                  : got !== 'none'
                    ? 'forward'
                    : closed
                      ? 'unlit'
                      : 'lightless',
                `program ${JSON.stringify({ mode, blending, shading, model, ...flags })}`,
              )
              const label = JSON.stringify({ mode, blending, shading, model, ...flags })
              assert.equal(got, expectedSource(mode, blending, shading, model, flags), label)
              // The record's model lane against the oracle, not against the table under test: the lightless rank (7) exactly where a standard
              // surface of the mode is lit by nothing.
              // The lane is the model word's low bits (`SURFACE_MODEL_MASK`) as the record writer sets them; the surface declares no fog rule.
              writeMaterialRecord(
                record,
                0,
                {
                  baseColor: [1, 1, 1],
                  emissive: [0, 0, 0],
                  attenuationColor: [1, 1, 1],
                  transparent: false,
                  alphaTest: 0,
                  translucencyLighting: mode,
                  shadingModel: shading,
                  model,
                } as unknown as MaterialSurface,
                noLayers,
                0,
              )
              const lane = record[MATERIAL_RECORD.at.model] & SURFACE_MODEL_MASK
              const lightless =
                model === SURFACE_MODEL.standard &&
                expectedSource(mode, 'normal', shading, model, {
                  lit: true,
                  water: false,
                  transmissive: false,
                }) === 'none'
              assert.equal(lane, lightless ? LIGHTLESS_MODEL : model, `lane ${label}`)
              assert.equal(LIGHTLESS_MODEL, 7)
              // The WGSL condition of `blendLightsOf`, per blend mode: the volume where the mode is not forward, the surface not a catcher,
              // the blend one of the two the text names and the lane not lightless.
              const wgslVolume =
                mode !== 'forward' &&
                model !== SURFACE_MODEL.shadow &&
                volumeRanks.has(BLEND_MODES.indexOf(blending)) &&
                lane !== LIGHTLESS_MODEL
              // The lit flag of the fragment: the item's, cleared by the unlit shading model (`blendShadingFlags`), tested by `blendLit`.
              const wgslLit = lit && shadingModelCode(shading) !== unlitCode
              if (got !== 'own' && wgslLit)
                assert.equal(wgslVolume, got === 'volume', `wgsl ${label}`)
              // An unlit or unlit-view-less surface takes no light whatever its mode: the lit path is closed before the volume is asked.
              if (got !== 'own' && !wgslLit) assert.equal(got, 'none', `closed ${label}`)
            }
})
