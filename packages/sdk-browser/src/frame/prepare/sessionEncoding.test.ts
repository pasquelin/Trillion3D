// A page's HDR picture (`texture.data` in half floats or floats) worn as a colour map does not decide
// the colour atlas's half-float pool: a compiled scene's chains keep their BC6H blocks — one map would
// take every chain to texels, eight times the bytes —, the map encoded into them on the GPU as Unreal
// adapts a texture into such a pool; a pool of texels holds it in half floats whatever it gave, as
// Unreal holds an HDR texture.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionEncoding } from './sessionEncoding.ts'
import { texture } from '../../materials/live/index.ts'
import { tileCatalogue } from '../../materials/virtual/catalogue.ts'
import { PREVIEW_ATLAS_HDR } from '../../../../sdk-core/src/texture/previewFormat.ts'
import type { TexturePreview } from '../../../../sdk-core/src/texture/previewContracts.ts'

/** A compiled half-float chain stored in BC6H. */
const bc6h = {
  layouts: { bc7: 'hdr', astc: 'hdr', etc2: 'hdr' },
  atlas: PREVIEW_ATLAS_HDR,
} as unknown as TexturePreview

const halves = texture.data(new Uint16Array(4), 1, 1, 'rgba16f'),
  bytes = texture.data(new Uint8Array(4), 1, 1)

test('a page’s floats leave a compiled scene’s half-float pool in its blocks, and take it, encoded into them', () => {
  const encoding = sessionEncoding('bc7', [bc6h], false)
  assert.equal(encoding.hdrBlocks, true, 'the cooked chains keep BC6H')
  assert.equal(encoding.formatOf('color', 'hdr'), 'bc6h-rgb-ufloat')
  const [, worn, plain] = tileCatalogue([halves, bytes], () => undefined, encoding, 'color')
  assert.equal(worn!.lane, 'hdr', 'its blocks encoded on the GPU (`scratchBlocks.ts`)')
  assert.equal(plain!.lane, 'lossless')
})

test('a pool of texels holds a page’s floats in half floats, whatever the device filters', () => {
  for (const filterable of [true, false]) {
    const encoding = sessionEncoding('bc7', [], filterable)
    assert.equal(encoding.formatOf('color', 'hdr'), 'rgba16float')
    const [, worn] = tileCatalogue([halves], () => undefined, encoding, 'color')
    assert.equal(worn!.lane, 'hdr')
  }
})
