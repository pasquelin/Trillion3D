// The translucency global illumination volume's programs: what the trace reads and adds, the cones' formats, the bindings against their layouts, the
// integration's writes and the probe cache's level.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { TRANSLUCENT_BOUNCE_RULES } from '../../../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import { filterGiProgram } from './filterWgsl.ts'
import { integrateGiProgram } from './integrateWgsl.ts'
import { traceGiProgram, TRACE_GI_BINDINGS } from './traceWgsl.ts'
import { MARK_GI_PROGRAM } from './markWgsl.ts'
import { quantizationErrorsOf } from '../../../post/taa/colorSpaceWgsl.ts'
import { lightDataPackingOf } from '../../../../../sdk-core/src/contracts/lightDataPackingOptions.ts'
import { translucentBounceConeFormat } from '../../../lighting/translucentBounce/layout.ts'

const values = resolveSettings(TRANSLUCENT_BOUNCE_RULES, {})

test('the trace reads the volume’s own cache numbers over the view probes’ parameters and chooses the probe cache’s level with the number one half', () => {
  // the trace reads the volume’s own cache numbers over the view probes’ parameters, copied to the thread
  {
    assert.match(
      traceGiProgram('rgba16float', undefined, false),
      /var<uniform> spBase:ViewProbeParams/,
    )
    assert.match(traceGiProgram('rgba16float', undefined, false), /var<private> sp:ViewProbeParams/)
    assert.match(traceGiProgram('rgba16float', undefined, false), /sp=spBase;/)
    assert.match(traceGiProgram('rgba16float', undefined, false), /sp\.cache=vec4f\(gi\.cache\.xyz/)
  }
  // the volume chooses the probe cache’s level for its cell with the number one half: it gathers the probes and takes the reach from the level whose edge fade is past a half
  {
    const program = traceGiProgram('rgba16float', undefined, false)
    assert.match(program, /const GI_COVERAGE_RANDOM:f32=0\.5;/)
    assert.match(program, /spCacheGatherOwnBiased\(giOrigin,bias,GI_COVERAGE_RANDOM\)/)
    assert.match(program, /spLocalReachBiased\(giOrigin,bias,GI_COVERAGE_RANDOM\)/)
  }
})

test('a cone’s light gets the sky light that leaks, the view probes’ own, at the end of its ray, before the pre-exposure and the intensity limit', () => {
  const program = traceGiProgram('rgba16float', undefined, false)
  // One helper, shared with the view probes: defined once, from the parameters the trace copies.
  assert.equal(program.match(/fn spSkyLeak\(/g)?.length, 1)
  // The end: the march's hit, the cache's distance, the furthest a ray looks where the cache covers none.
  assert.match(
    program,
    /if\(marched\.hit\)\{return marched\.lighting\+spSkyLeak\(d,marched\.distance\);\}/,
  )
  assert.match(
    program,
    /let far=spFarOf\(giOrigin,d,gi\.trace\.x\);\s*return far\.radiance\+spSkyLeak\(d,far\.distance\);/,
  )
  assert.match(program, /return reflectionEnvironment\(d,0\.0\)\+spSkyLeak\(d,spMaxTrace\(\)\);/)
  // The exposure and the limit come after the cone's light.
  assert.match(
    program,
    /radiance=giCone\(equalAreaDecode\(\(cone\+share\.noise\)\/f32\(res\)\)\)\*gi\.trace\.z;/,
  )
})

test('the cones’ light is in half floats by default, in the 11-11-10 floats where the setting asks and the device grants texture-formats-tier1, as the setting asks', () => {
  const tier1 = new Set(['texture-formats-tier1'])
  const none = new Set<string>()
  assert.equal(
    values.translucentBounceLightingDataFormat,
    'rgba16',
    'the default keeps more precision than 11-11-10 floats, on purpose',
  )
  assert.equal(
    translucentBounceConeFormat(
      tier1,
      lightDataPackingOf(values.translucentBounceLightingDataFormat, 'r11g11b10'),
    ),
    'rgba16float',
  )
  assert.equal(
    translucentBounceConeFormat(tier1, 'r11g11b10'),
    'rg11b10ufloat',
    'the 11-11-10 format',
  )
  assert.equal(translucentBounceConeFormat(none, 'r11g11b10'), 'rgba16float')
  assert.equal(translucentBounceConeFormat(tier1, 'rgba16'), 'rgba16float')
  assert.equal(translucentBounceConeFormat(none, 'rgba32'), 'rgba32float')
  // Only the 11-11-10 programs open with the language extension, and each dithers to its format’s mantissas (6, 6, 5 bits against 10).
  const packed = [
    traceGiProgram('rg11b10ufloat', undefined, false),
    filterGiProgram('rg11b10ufloat'),
  ]
  const half = [
    traceGiProgram('rgba16float', undefined, false),
    filterGiProgram('rgba16float'),
    integrateGiProgram('rgba16float', 'rgba16float'),
  ]
  for (const text of packed) {
    assert.match(text, /^requires texture_formats_tier1;/m)
    assert.match(text, /texture_storage_3d<rg11b10ufloat,write>/)
    assert.ok(text.includes(quantizationErrorsOf('rg11b10ufloat')))
  }
  // The integration writes the volume in half floats whatever the cones’ format, the ambient light dithered to the packed mantissas: no
  // storage texture of the packed format, so no extension.
  const integrated = integrateGiProgram('rg11b10ufloat', 'rgba16float')
  assert.doesNotMatch(integrated, /^requires texture_formats_tier1;/m)
  assert.ok(integrated.includes(quantizationErrorsOf('rg11b10ufloat')))
  for (const text of half) {
    assert.doesNotMatch(text, /^requires texture_formats_tier1;/m)
    assert.match(text, /texture_storage_3d<rgba16float,write>/)
    assert.ok(text.includes(quantizationErrorsOf('rgba16float')))
  }
})

test('the programs bind the textures and buffers their layouts name, and nothing twice', () => {
  for (const [name, text] of [
    ['mark', MARK_GI_PROGRAM],
    ['trace', traceGiProgram('rgba16float', undefined, false)],
    ['trace packed', traceGiProgram('rg11b10ufloat', undefined, false)],
    ['filter', filterGiProgram('rgba16float')],
    ['filter packed', filterGiProgram('rg11b10ufloat')],
    ['integrate', integrateGiProgram('rgba16float', 'rgba16float')],
    ['integrate packed', integrateGiProgram('rg11b10ufloat', 'rgba16float')],
  ] as const) {
    const bound = [...text.matchAll(/@group\((\d+)\) @binding\((\d+)\)/g)].map(
      (m) => `${m[1]}:${m[2]}`,
    )
    assert.equal(new Set(bound).size, bound.length, `${name}: a binding twice`)
  }
  assert.equal(TRACE_GI_BINDINGS.at.frame, 1)
})

test('the integration writes the fog’s volume before the history and the intensity, then the volume the surfaces read', () => {
  const text = integrateGiProgram('rgba16float', 'rgba16float')
  assert.match(text, /var fogVolume:texture_storage_3d/)
  const bound = [...text.matchAll(/@group\(0\) @binding\((\d+)\)/g)].map((m) => m[1])
  assert.deepEqual(bound.sort(), ['0', '1', '2', '3', '4', '5'])
  // The ambient light (the constant band, to the format’s precision) in the first half of the volume’s slices, the luminance of each linear
  // band in the second; the history reads the volume of the image before and rebuilds the linear bands with the ambient light’s colour.
  assert.match(
    text,
    /textureStore\(volume,id,vec4f\(giQuantize\(sh\.c\[0\],id\.xy,id\.z\),0\.0\)\)/,
  )
  assert.match(
    text,
    /textureStore\(volume,vec3u\(id\.xy,id\.z\+slices\),vec4f\(luminance\(sh\.c\[1\]\),luminance\(sh\.c\[2\]\),luminance\(sh\.c\[3\]\),0\.0\)\)/,
  )
  assert.match(text, /giSampleVolume\(history,historySampler,uvw,slices\)/)
  assert.match(text, /var volume:texture_storage_3d<rgba16float,write>/)
  // Where the ambient light is single floats the volume is, the directional light with it; the ambient light packed is written to the
  // packed precision (`giQuantize`) into half floats, which hold the packed floats exactly.
  assert.match(
    integrateGiProgram('rgba32float', 'rgba32float'),
    /var volume:texture_storage_3d<rgba32float,write>/,
  )
  assert.match(
    integrateGiProgram('rg11b10ufloat', 'rgba16float'),
    /var volume:texture_storage_3d<rgba16float,write>/,
  )
})

test('a volume whose own format is global follows the shared lighting data format, and its own wins otherwise', () => {
  assert.equal(lightDataPackingOf('global', 'r11g11b10'), 'r11g11b10')
  assert.equal(lightDataPackingOf('global', 'rgba32'), 'rgba32')
  assert.equal(lightDataPackingOf('rgba16', 'r11g11b10'), 'rgba16')
})
