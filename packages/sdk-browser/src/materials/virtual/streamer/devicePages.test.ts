// The registry of a page's texture pages (`devicePages.ts`): a session sits on the pages open on its
// device in its encoding, or on any when its textures are all host pictures, once open when another
// session opens them; a texture held by pages of two devices, of two encodings, or opened apart is
// said held twice, once a residency, with why.
import test from 'node:test'
import assert from 'node:assert/strict'
import { poolEncoding } from '../../texture/blockFormats.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import {
  closeResidency,
  heldApart,
  holdsTexture,
  letGoTexture,
  openingOn,
  openingResidency,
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

test('a session opening pages is waited for by one beside it that would sit on them, until open or failed', async () => {
  const device = {} as GPUDevice,
    rgba = residency(device),
    bc7 = poolEncoding('bc7')
  assert.equal(openingOn(device, rgba.encoding, true), undefined, 'none under way')
  const opened = openingResidency(device, rgba.encoding)
  const waited = openingOn(device, rgba.encoding, false)
  assert.ok(waited, 'a session of its encoding waits for it')
  assert.ok(
    openingOn(device, bc7, true) === waited,
    'one of host pictures alone, whatever its encoding',
  )
  assert.equal(openingOn(device, bc7, false), undefined, 'another encoding opens its own')
  assert.equal(openingOn({} as GPUDevice, rgba.encoding, true), undefined, 'none on another device')
  openResidency(rgba)
  opened()
  await waited
  assert.equal(openingOn(device, rgba.encoding, true), undefined, 'ended')
  assert.equal(residencyOn(device, rgba.encoding, false), rgba, 'open: the waiter sits on it')
  closeResidency(rgba)
  // A failed opening ends alike: its waiters look again, and find none open.
  const failed = openingResidency(device, rgba.encoding)
  const again = openingOn(device, rgba.encoding, false)
  failed()
  await again
  assert.equal(openingOn(device, rgba.encoding, false), undefined)
  assert.equal(
    residencyOn(device, rgba.encoding, false),
    undefined,
    'none open: the waiter opens its own',
  )
})

// Where both read as one encoding twice: "two encodings (rgba8…, rgba8…)".
test('a texture held on two residencies of one device and one encoding is said opened apart', () => {
  const texture = new Texture(null)
  const one = residency({}),
    twin = residency(one.device)
  holdsTexture(texture, one)
  holdsTexture(texture, twin)
  const why = heldApart(texture, twin) ?? ''
  assert.match(why, /opened their pages apart/)
  assert.doesNotMatch(why, /two encodings/)
})
