// The hair BSDF's table: the rule of the reference it follows, read in its text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HAIR_LUT_WGSL } from './hairLutWgsl.ts'
import { hairLutFor, type HairTable } from './hairLutPass.ts'
import { hairLutAbsorptions } from './hairLutSize.ts'

test('the table is the hair BSDF averaged over the sphere in two halves, and its absorption slices are a square', () => {
  assert.match(HAIR_LUT_WGSL, /if\(sampleDirection\.x>0\.0\)\{back\+=value;backCount\+\+;\}/)
  assert.deepEqual([1, 2, 4, 15, 16, 17].map(hairLutAbsorptions), [1, 1, 4, 9, 16, 16])
})

test('a table serves the settings it was made for, its absorptions taken down to the square', () => {
  const asked = { angles: 64, roughnesses: 64, absorptions: 17, sampleScale: 1 }
  const lut = { settings: { ...asked, absorptions: 16 } } as HairTable
  assert.ok(hairLutFor(lut, asked), 'the same square of absorptions')
  assert.ok(!hairLutFor(lut, { ...asked, angles: 32 }))
  assert.ok(!hairLutFor(lut, { ...asked, roughnesses: 32 }))
  assert.ok(!hairLutFor(lut, { ...asked, absorptions: 9 }))
  assert.ok(!hairLutFor(lut, { ...asked, sampleScale: 2 }))
  assert.ok(!hairLutFor(undefined, asked), 'none made yet')
})
