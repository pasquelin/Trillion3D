import assert from 'node:assert/strict'
import test from 'node:test'
import {
  blendVariantPipeline,
  composesOffscreen,
  countsBlendOverdraw,
  DIAGNOSTIC_BLEND_WGSL,
  replacesStages,
  resolveDiagnosticGpuVariant,
  selectionRepeat,
  stageVariant,
} from './gpuVariant.ts'
import type { DiagnosticGpuVariant } from './gpuVariant.ts'
import { DIAGNOSTIC_GPU_VARIANTS } from './gpuVariants.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'

test('no variant requested: nothing to check, nothing to mount', () => {
  assert.equal(resolveDiagnosticGpuVariant(undefined, 'summary'), undefined)
  assert.deepEqual(blendVariantPipeline(undefined), { entryPoint: 'fs', writeMask: 0xf })
  assert.equal(countsBlendOverdraw(undefined), false)
  assert.equal(composesOffscreen(undefined), false)
})

test('a variant is refused outside the "trace" detail', () => {
  for (const detail of ['summary', undefined] as const)
    assert.throws(
      () => resolveDiagnosticGpuVariant('blend-flat', detail),
      /DIAGNOSTIC_GPU_VARIANT_REQUIRES_TRACE/,
    )
  assert.equal(resolveDiagnosticGpuVariant('blend-flat', 'trace'), 'blend-flat')
})

test('an unknown name is refused, even under "trace"', () => {
  assert.throws(
    () => resolveDiagnosticGpuVariant('transparents-rapides', 'trace'),
    /DIAGNOSTIC_GPU_VARIANT_UNKNOWN/,
  )
})

test('each variant neutralises a single factor, and its stage exists in the module', () => {
  const expected: Partial<Record<DiagnosticGpuVariant, { entryPoint: string; writeMask: number }>> =
    {
      'blend-flat': { entryPoint: 'fsPlat', writeMask: 0xf },
      'blend-vertices': { entryPoint: 'fsJete', writeMask: 0xf },
      'blend-no-colour': { entryPoint: 'fs', writeMask: 0 },
      'blend-overdraw': { entryPoint: 'fsPlat', writeMask: 0 },
    }
  // Any other variant — presentation, cut, geometry — leaves blend its production stage.
  const production = { entryPoint: 'fs', writeMask: 0xf }
  for (const variant of DIAGNOSTIC_GPU_VARIANTS) {
    const pipeline = blendVariantPipeline(variant)
    assert.deepEqual(pipeline, expected[variant] ?? production, variant)
    if (pipeline.entryPoint !== 'fs')
      assert.match(
        wgslSource(DIAGNOSTIC_BLEND_WGSL),
        new RegExp(`@fragment fn ${pipeline.entryPoint}\\(`),
      )
  }
})

test('counting and off-screen presentation are turned on only by their variant', () => {
  const comptant = DIAGNOSTIC_GPU_VARIANTS.filter(countsBlendOverdraw)
  const offscreen = DIAGNOSTIC_GPU_VARIANTS.filter(composesOffscreen)
  assert.deepEqual(comptant, ['blend-overdraw'])
  assert.deepEqual(offscreen, ['present-offscreen'])
})

test('every variant replaces a stage but the class-less descent, which the stages never see', () => {
  assert.equal(replacesStages(undefined), false)
  assert.equal(stageVariant(undefined), undefined)
  for (const variant of DIAGNOSTIC_GPU_VARIANTS) {
    const production = variant === 'descent-cells-untested'
    assert.equal(replacesStages(variant), !production, variant)
    assert.equal(stageVariant(variant), production ? undefined : variant, variant)
  }
})

test('only the two cut variants re-encode it, and each its share', () => {
  assert.equal(selectionRepeat(undefined), null)
  assert.equal(selectionRepeat('blend-flat'), null)
  assert.equal(selectionRepeat('selection-doubled'), 'all')
  assert.equal(selectionRepeat('selection-head-doubled'), 'head')
})
