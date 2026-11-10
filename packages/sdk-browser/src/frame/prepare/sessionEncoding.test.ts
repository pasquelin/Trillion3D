// A page's HDR picture (`texture.data` in half floats or floats) worn as a colour map decides the
// colour atlas's half-float pool: texels, never BC6H blocks it could not fill, half floats whatever
// it gave, as Unreal holds an HDR texture.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionEncoding } from './sessionEncoding.ts'
import { texture } from '../../materials/live/index.ts'
import { PREVIEW_ATLAS_HDR } from '../../../../sdk-core/src/texture/previewFormat.ts'
import type { TexturePreview } from '../../../../sdk-core/src/texture/previewContracts.ts'

/** A compiled half-float chain stored in BC6H. */
const bc6h = {
  layouts: { bc7: 'hdr', astc: 'hdr', etc2: 'hdr' },
  atlas: PREVIEW_ATLAS_HDR,
} as unknown as TexturePreview

const halves = texture.data(new Uint16Array(4), 1, 1, 'rgba16f'),
  floats = texture.data(new Float32Array(4), 1, 1, 'rgba32f'),
  bytes = texture.data(new Uint8Array(4), 1, 1)

test('a page’s floats keep the half-float pool in texels, a compiled scene’s alone in blocks', () => {
  assert.equal(sessionEncoding('bc7', [bc6h], [bytes], false).hdrBlocks, true)
  const mixed = sessionEncoding('bc7', [bc6h], [bytes, halves], false)
  assert.equal(mixed.hdrBlocks, false)
  assert.equal(mixed.formatOf('color', 'hdr'), 'rgba16float')
})

test('floats are held in half floats, as half floats are, whatever the device filters', () => {
  assert.equal(sessionEncoding('bc7', [], [floats], true).formatOf('color', 'hdr'), 'rgba16float')
  assert.equal(sessionEncoding('bc7', [], [floats], false).formatOf('color', 'hdr'), 'rgba16float')
  assert.equal(sessionEncoding('bc7', [], [halves], true).formatOf('color', 'hdr'), 'rgba16float')
})
