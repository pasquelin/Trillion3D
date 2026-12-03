// What each kind of material reads (`MATERIAL_READS`), as its probe reads it off the words the
// passes read of its records (`generate:shared-rules --check` holds the printed table to the probe):
// a kind reads what its surface draws, by its shading model and its blend, and no more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MATERIAL_READS } from '../../../packages/sdk-core/src/llm/materialReads.ts'
import { OBJECT_DEFAULTS_SCHEMA } from '../../../packages/sdk-core/src/llm/objectDefaultsSchema.ts'
import { holds, reads } from './materialReads.fixture.ts'

const { kinds } = MATERIAL_READS

test('the LLM kit publishes the reads, a row a kind', () => {
  assert.equal(OBJECT_DEFAULTS_SCHEMA.reads.Material, MATERIAL_READS)
  assert.deepEqual(Object.keys(kinds), OBJECT_DEFAULTS_SCHEMA.types.Material.kinds)
})

test('a kind reads what its surface model reads, and no more', () => {
  holds([
    ['meshBasic', ['color', 'map', 'opacity'], ['roughness', 'normalMap', 'aoMap'], '', 'blend'],
    ['meshLambert', ['emissive', 'normalMap', 'aoMap'], ['metalness', 'roughnessMap', 'shininess']],
    ['meshPhong', ['shininess', 'normalMap'], ['metalness', 'roughness', 'roughnessMap']],
    ['meshStandard', ['metalness', 'emissiveIntensity', 'clearcoat', 'sheenColor'], ['shininess']],
    ['meshStandard', ['irisMask', 'irisDistance'], ['subsurfaceOpacity'], 'eye'],
    ['meshStandard', ['subsurfaceOpacity'], ['irisMask', 'irisDistance'], 'subsurface'],
    ['meshStandard', [], ['subsurfaceOpacity', 'irisMask'], 'hair'],
    ['meshMatcap', ['matcap', 'color'], ['map', 'normalMap']],
    ['meshNormal', ['displacementMap'], ['color', 'map']],
    ['points', ['size'], ['dashSize']],
    ['line', ['linewidth'], ['dashSize']],
    ['lineDashed', ['dashSize', 'gapSize', 'scale'], ['size']],
    ['sprite', ['rotation', 'sizeAttenuation'], ['metalness']],
    ['volume', ['albedo', 'extinction', 'emissiveIntensity'], ['color', 'map']],
    ['lightPattern', ['emissive', 'emissiveMap'], ['color', 'opacity']],
    ['postProcess', ['blendableLocation', 'stencilRefValue'], ['color', 'emissive']],
    ['deferredDecal', ['color', 'opacity', 'blending'], ['roughness', 'map']],
  ])
  for (const kind of Object.keys(kinds))
    assert.ok(
      ['physics', 'density', 'friction', 'restitution', 'rubber', 'print'].every((name) =>
        reads(kind, name),
      ),
      `${kind}'s body reads its matter`,
    )
})

test('an unlit kind reads no shading model, lighting or see-through lighting setting', () => {
  const lighting = [
    'shadingModel',
    'normalCurvatureToRoughness',
    'litFrom',
    'translucentLocalLightShadow',
    'translucentLocalLightShadowQuality',
    'contactShadows',
  ]
  for (const kind of ['meshBasic', 'points', 'line', 'sprite'])
    for (const blend of ['opaque', 'blend']) holds([[kind, ['color'], lighting, '', blend]])
})

test('a lit kind of the unlit shading model reads its glow alone, an eye its iris in the metal’s place', () => {
  const lit = ['metalness', 'roughness', 'normalMap', 'clearcoat', 'sheen', 'roughnessMap']
  holds([
    ['meshStandard', [...lit, 'emissive'], [], 'defaultLit'],
    ['meshStandard', ['emissive', 'emissiveMap'], lit, 'unlit'],
    ['meshLambert', ['emissive'], ['normalMap', 'aoMap'], 'unlit'],
    [
      'meshStandard',
      ['irisMask', 'irisDistance', 'roughness'],
      ['metalness', 'metalnessMap'],
      'eye',
    ],
    ['meshStandard', [], ['subsurfaceColor', 'subsurfaceMap', 'subsurfaceOpacity'], 'eye'],
    // The transparent pass transmits every lit layer's thin colour, whatever its model.
    ['meshStandard', ['subsurfaceColor', 'subsurfaceMap'], [], 'eye', 'blend'],
    ['meshStandard', ['subsurfaceColor'], ['subsurfaceOpacity'], 'hair', 'blend'],
    ['meshStandard', [], ['subsurfaceColor', 'subsurfaceMap'], 'hair'],
    ['meshStandard', ['subsurfaceColor', 'subsurfaceMap', 'subsurfaceOpacity'], [], 'subsurface'],
  ])
})

/** The settings only the transparent pass reads: its fog and clouds, its passes, its shadow, and its
 *  lighting — a lit surface's. */
const SEE_THROUGH = [
  'cloudFog',
  'computeFogPerPixel',
  'twoSidedPasses',
  'translucencyPass',
  'transparentShadow',
  'litFrom',
  'contactShadows',
  'translucentLocalLightShadow',
  'translucentLocalLightShadowQuality',
  'translucentDirectionalLightShadowQuality',
  'translucentShadowDensityScale',
  'translucentShadowStartOffset',
  'translucentSelfShadowDensityScale',
  'translucentSelfShadowSecondDensityScale',
  'translucentSelfShadowSecondOpacity',
  'translucentBackscatteringExponent',
  'translucentMultipleScatteringExtinction',
]

test('an opaque surface reads no opacity and no see-through setting; a masked one its opacity, a blended or transmissive one them all', () => {
  const opaque = [...SEE_THROUGH, 'opacity', 'opacityMaskClipValue', 'ditherOpacityMask', 'ior']
  holds([
    ['meshStandard', ['transmission', 'alphaTest', 'transparent', 'blending'], opaque],
    [
      'meshStandard',
      [...SEE_THROUGH, 'opacity', 'ior'],
      ['opacityMaskClipValue', 'alphaTest'],
      '',
      'blend',
    ],
    ['meshStandard', ['opacity', 'ditherOpacityMask', 'alphaTest'], SEE_THROUGH, '', 'mask'],
    ['meshStandard', ['opacityMaskClipValue'], [], '', 'mask', true],
    // A transmission cut at its alpha test reads its opacity there; its cloth is the transmission's.
    [
      'meshStandard',
      [...SEE_THROUGH, 'ior', 'thickness', 'opacity'],
      ['sheen', 'sheenColor', 'displacementMap'],
      '',
      'transmissive',
    ],
  ])
  // A transmission composed otherwise than normally is refused: nothing of it is read there.
  for (const blend of ['additive', 'subtractive', 'multiply', 'alphaHoldout'])
    holds([['meshStandard', [], ['transmission', 'ior', 'thickness'], '', blend]])
  // The cutout reads the opacity of every kind's plain material (`maskKeep`).
  for (const kind of ['meshBasic', 'meshLambert', 'meshPhong', 'points', 'sprite'])
    holds([[kind, ['opacity'], [], '', 'mask']])
})

test('a layer that holds out reads its coverage alone: its opacity, its map’s alpha and its vertices’', () => {
  holds([
    [
      'meshStandard',
      ['opacity', 'map', 'vertexColors'],
      ['color', 'metalness', 'emissive', 'ior'],
      '',
      'alphaHoldout',
    ],
    ['meshBasic', ['opacity', 'map', 'vertexColors'], ['color'], '', 'alphaHoldout'],
  ])
})

test('a blended lit surface reads its cloth and its coat’s normal map, as the opaque one does', () => {
  const lobes = [
    'sheen',
    'sheenColor',
    'sheenRoughness',
    'sheenColorMap',
    'sheenRoughnessMap',
    'clearcoatNormalMap',
  ]
  for (const blend of ['opaque', 'blend', 'alphaComposite'])
    holds([['meshStandard', lobes, [], '', blend]])
})

test('a glow’s intensity is read wherever its colour is, a sky’s masked glow among it', () => {
  for (const kind of ['meshBasic', 'meshNormal', 'meshDepth', 'points', 'line', 'sprite', 'shadow'])
    holds([[kind, ['emissive', 'emissiveIntensity'], [], '', 'mask']])
  holds([['meshBasic', ['emissiveIntensity'], [], 'fromMaterialExpression', 'mask']])
})
