// A view that loses its shadow context keeps the table of the light profiles, which lie before the records
// and go through the staging buffer in bands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import {
  objectShadowReadResources,
  publishObjectShadowRead,
  releaseObjectShadowRead,
} from './objectShadowSelf.ts'
import { PROFILES, adopt, input, setup, type Setup } from './objectShadowPublish.fixture.ts'

installGpuGlobals()

test('a view that loses its shadow context keeps the table of the light profiles: only the records go', async () => {
  const s = setup('folded', 1)
  const rt = s.rt as unknown as { lights: unknown; blendState: unknown; gpu: object }
  rt.lights = {
    lightProfile: {
      atlas: { figures: () => ({ texture: PROFILES, side: 16, slices: 2, writes: 1 }) },
    },
  }
  rt.blendState = { blendGpu: new Array(3) }
  const items = input(1, () => 0)
  items.casting.fill(1)
  await adopt(s, items)
  publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items)
  const made = s.created.length
  releaseObjectShadowRead(rt.gpu, true)
  ;(s.rt as unknown as { run: { frame: number } }).run.frame = 2
  const resources = objectShadowReadResources(s.rt, s.device)
  assert.ok(resources?.packed)
  assert.equal(s.created.length, made, 'the table stays, none is made again')
  // The records went, but the profiles' rows lie before them and stayed: nothing is copied or submitted again.
  assert.equal(s.submits.length, 0)
  ;(s.rt as unknown as { run: { frame: number } }).run.frame = 3
  objectShadowReadResources(s.rt, s.device)
  assert.equal(s.submits.length, 0, 'a still image copies and submits nothing')
  assert.equal(s.created.length, made)
  releaseObjectShadowRead(rt.gpu)
})

/** Gives the view the profiles' table of two slices and adopts two casting items into its image. */
async function adoptedProfiles(s: Setup) {
  const rt = s.rt as unknown as { lights: unknown; blendState: unknown }
  rt.lights = {
    lightProfile: {
      atlas: { figures: () => ({ texture: PROFILES, side: 16, slices: 2, writes: 1 }) },
    },
  }
  rt.blendState = { blendGpu: new Array(2) }
  const items = input(2, (i) => i)
  items.casting.fill(1)
  await adopt(s, items)
  return items
}

test('the profiles lie before the records: a second publication of the image copies and submits nothing more', async () => {
  const s = setup('folded', 1)
  const items = await adoptedProfiles(s)
  // The profiles alone first, then the depth pass's records in the same image.
  assert.ok(objectShadowReadResources(s.rt, s.device)?.packed)
  assert.equal(s.submits.length, 1)
  const profileCopies = () => s.copies.filter((c) => c === 'in 2').length
  const copied = profileCopies()
  assert.ok(copied > 0)
  assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items))
  assert.equal(s.submits.length, 1, 'no second command buffer')
  assert.equal(profileCopies(), copied, 'the profiles are not copied again')
  releaseObjectShadowRead({})
})

test('the profiles go through the staging buffer in bands that fit the device’s buffer size', async () => {
  const s = setup('folded', 1, { maxBufferSize: 1024 })
  await adoptedProfiles(s)
  s.copies.length = 0
  objectShadowReadResources(s.rt, s.device)
  // 256 bytes a texture row, 4 rows a band: 2 slices of 16 rows are 8 bands, each out and in.
  assert.equal(s.copies.filter((c) => c.startsWith('out')).length, 8)
  assert.equal(s.copies.filter((c) => c.startsWith('in')).length, 8)
  releaseObjectShadowRead({})
})
