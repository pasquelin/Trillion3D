// The registry of a page's texture pages (`devicePages.ts`): a session sits on the pages open on its
// device in its encoding, or on any when its textures are all host pictures; a texture held by
// pages of two devices or of two encodings is said held twice, once a residency, with why.
import test from 'node:test'
import assert from 'node:assert/strict'
import { poolEncoding } from '../../texture/blockFormats.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import {
  closeResidency,
  heldApart,
  holdsTexture,
  letGoTexture,
  openResidency,
  residencyOn,
} from './devicePages.ts'

const residency = (device: object, encoding = poolEncoding(undefined)) => ({
  device: device as GPUDevice,
  encoding,
  seats: 1,
})

test('a session sits on the pages of its device in its encoding, or any when it adopts one', () => {
  const device = {},
    rgba = residency(device),
    bc7 = residency(device, poolEncoding('bc7'))
  openResidency(bc7)
  assert.equal(
    residencyOn(device as GPUDevice, rgba.encoding, false),
    undefined,
    'not in its encoding',
  )
  assert.equal(
    residencyOn(device as GPUDevice, rgba.encoding, true),
    bc7,
    'host pictures: any pages',
  )
  assert.equal(
    residencyOn({} as GPUDevice, bc7.encoding, true),
    undefined,
    'none on another device',
  )
  openResidency(rgba)
  assert.equal(residencyOn(device as GPUDevice, rgba.encoding, false), rgba)
  closeResidency(rgba)
  closeResidency(bc7)
  assert.equal(residencyOn(device as GPUDevice, bc7.encoding, true), undefined, 'closed: none')
})

test('a texture held on two devices, or in two encodings, is said once a residency, with why', () => {
  const texture = new Texture(null)
  const engine = residency({}),
    page = residency({}),
    blocks = residency(engine.device, poolEncoding('bc7'))
  holdsTexture(texture, engine)
  assert.equal(heldApart(texture, engine), undefined, 'held once: nothing to say')
  holdsTexture(texture, page)
  assert.match(heldApart(texture, page) ?? '', /two devices/)
  assert.equal(heldApart(texture, page), undefined, 'said once')
  letGoTexture(texture, page)
  holdsTexture(texture, blocks)
  assert.match(heldApart(texture, blocks) ?? '', /two encodings/)
  letGoTexture(texture, blocks)
  holdsTexture(texture, engine)
  letGoTexture(texture, engine)
  assert.equal(heldApart(texture, residency({})), undefined, 'a slot of each given back: held once')
})
