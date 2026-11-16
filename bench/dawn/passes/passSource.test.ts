import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findPassSources, labelStem } from './passSource.ts'

const SOURCES: [string, string][] = [
  ['a/labels.ts', "export const TAA_PASS = 'Trillion3D temporal antialiasing'\n"],
  [
    'a/taa.ts',
    "import { TAA_SHADER } from './taaWgsl.ts'\nimport { TAA_PASS } from './labels.ts'\n\nexport function encodeTaa(encoder) {\n  const pass = encoder.beginRenderPass({ label: TAA_PASS })\n  pass.end()\n}\n",
  ],
  [
    'b/raster.ts',
    "import { SHADER } from './rasterWgsl.ts'\nclass Raster {\n  encode(encoder, k) {\n    encoder.beginRenderPass({ label: `paged shadow map.render.raster ${k}` })\n  }\n}\n",
  ],
]

test('a label constant leads to the file that begins the pass, its function and its shaders', () => {
  const found = findPassSources(SOURCES, ['temporal antialiasing'])
  const taa = found.get('temporal antialiasing')!
  assert.equal(taa.file, 'a/taa.ts')
  assert.equal(taa.fn, 'encodeTaa')
  assert.equal(taa.line, 5)
  assert.deepEqual(taa.shaders, ['./taaWgsl.ts'])
})

// The one-pass shadow projection: its label a constant built on the engine's prefix, begun by a compute run through a
// descriptor; a layout of the per-light path's mentions the label's last part in the same folder, and is no encoder.
const BUILT: [string, string][] = [
  ['src/labels.ts', "export const PAGED_SHADOW_PASS_PREFIX = 'paged shadow map.'\n"],
  [
    'src/pagedShadow/perLight.ts',
    "export function perLight(device) {\n  device.createBindGroupLayout({\n    label: 'paged shadow map.projection.perLight',\n  })\n}\n",
  ],
  [
    'src/pagedShadow/pipelines.ts',
    "import { PAGED_SHADOW_PASS_PREFIX } from '../labels.ts'\nexport const PAGED_SHADOW_PROJECTION_PASS = `${PAGED_SHADOW_PASS_PREFIX}projection`\n",
  ],
  [
    'src/pagedShadow/pass.ts',
    "import { projectionWgsl } from './projectionWgsl.ts'\nimport {\n  PAGED_SHADOW_PROJECTION_PASS,\n} from './pipelines.ts'\nconst PROJECTION_PASS = { label: PAGED_SHADOW_PROJECTION_PASS }\nexport function encodeProjection(steps) {\n  const pass = steps.pass(PROJECTION_PASS)\n  pass.dispatchWorkgroups(1)\n}\n",
  ],
]

test('a label built on a prefix constant leads past a mere mention to the run that begins it through its descriptor', () => {
  const found = findPassSources(BUILT, ['pagedShadow.projection']).get('pagedShadow.projection')!
  assert.deepEqual([found.file, found.line, found.fn], ['src/pagedShadow/pass.ts', 7, 'encodeProjection'])
  assert.deepEqual(found.shaders, ['./projectionWgsl.ts'])
})

test('a batch label with a number finds its templated label, a name nothing holds finds nothing', () => {
  const found = findPassSources(SOURCES, ['paged shadow map.render.raster *', 'no such pass'])
  assert.equal(found.get('paged shadow map.render.raster *')?.file, 'b/raster.ts')
  assert.equal(found.get('paged shadow map.render.raster *')?.fn, 'encode')
  assert.equal(found.has('no such pass'), false)
  assert.equal(labelStem('Trillion3D paged shadow map.render.raster 12'), 'pagedShadow.render.raster')
})
