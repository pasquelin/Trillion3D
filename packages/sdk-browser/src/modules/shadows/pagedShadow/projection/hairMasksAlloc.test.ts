// The strands' shadow masks an image asks at every image (`ensureHairMasks`), found held where they fit, are answered with no
// context made: their making is a function of its own (`makeHairMasks`), where its closures read the asking call's arguments
// and put them in a context every call made, the one that found the masks held too. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): a context made a call weighs
// sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { heldGroup } from '../../../../gpu/bind/bindIdentity.ts'
import { ensureHairMasks, type HairProjectionHeld } from './hairProjectionPass.ts'
import type { PagedShadowProjectionTarget } from './projectionPass.ts'

test('the strands’ masks, found held, are answered allocating nothing; a larger image makes them again', () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const held: HairProjectionHeld = { suns: heldGroup(), locals: heldGroup() }
  const target = { localFormat: 'r32uint' } as PagedShadowProjectionTarget
  const masks = ensureHairMasks(device, held, target, 256, 128, 2, 'r32uint')
  assert.ok(masks?.suns && masks.locals, 'made, the suns’ and the local lights’')
  assert.equal(ensureHairMasks(device, held, target, 200, 100, 2, 'r32uint'), masks, 'kept')
  let other = 0
  const bytes = grown(() => {
    if (ensureHairMasks(device, held, target, 256, 128, 2, 'r32uint') !== masks) other++
  }, [ensureHairMasks])
  assert.equal(other, 0, 'the same masks at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  const larger = ensureHairMasks(device, held, target, 512, 128, 2, 'r32uint')
  assert.ok(larger && larger !== masks && larger.width === 512, 'made again for a larger image')
})
