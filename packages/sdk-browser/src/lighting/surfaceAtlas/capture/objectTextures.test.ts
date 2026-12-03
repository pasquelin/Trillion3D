import test from 'node:test'
import assert from 'node:assert/strict'
import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'
import { texturesLanded } from './objectTextures.ts'

const colour = { id: 'colour' } as unknown as Texture,
  normal = { id: 'normal' } as unknown as Texture,
  other = { id: 'other' } as unknown as Texture
const slots = {
  mapLayer: new Map([
    [colour, 1],
    [other, 2],
  ]),
  dataLayer: new Map([[normal, 1]]),
}
const atlases = {
  color: { textures: [undefined, { landed: 3 }, { landed: 50 }] },
  data: { textures: [undefined, { landed: 4 }] },
}

test('a surface reads the tiles landed of the textures it wears, in both atlases, and of no other', () => {
  assert.equal(texturesLanded(atlases, slots, { version: 1, map: colour, normalMap: normal }), 7)
  assert.equal(texturesLanded(atlases, slots, { version: 1, map: colour }), 3)
  assert.equal(texturesLanded(atlases, slots, { version: 1 }), 0, 'it wears none')
  assert.equal(texturesLanded(atlases, slots, undefined), 0, 'no surface')
  const unslotted = { id: 'unslotted' } as unknown as Texture
  assert.equal(texturesLanded(atlases, slots, { version: 1, map: unslotted }), 0, 'no slot')
})
