// The hair BSDF's table: the rule of the reference it follows, read in its text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HAIR_LUT_WGSL } from './hairLutWgsl.ts'
import { hairLutKey } from './hairLutPass.ts'
import { hairLutAbsorptions } from './hairLutSize.ts'

test('the table is the hair BSDF averaged over the sphere in two halves, and its absorption slices are a square', () => {
  assert.match(HAIR_LUT_WGSL, /if\(sampleDirection\.x>0\.0\)\{back\+=value;backCount\+\+;\}/)
  assert.deepEqual([1, 2, 4, 15, 16, 17].map(hairLutAbsorptions), [1, 1, 4, 9, 16, 16])
  assert.equal(
    hairLutKey({ angles: 64, roughnesses: 64, absorptions: 16, sampleScale: 1 }),
    '64 64 16 1',
  )
})
