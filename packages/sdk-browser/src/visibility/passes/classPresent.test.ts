// What the resident clusters' classes open: the voxel slots where a voxel class is resident, the
// hardware depth's seed of the software raster's plane where a class may cut its pixels out — a
// cutout's (`HAS_MASK`) or a graph's, whose mask its key does not say —, each while such a class
// stays. Defect this test catches: the seed's gate read off another feature, left out for a graph's
// mask, or kept from a listing of the classes the scene has left.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutoutsPresent, voxelsPresent } from './slotWalk.ts'
import { createPresentClasses, noteClass } from '../../gpu/core/presentClasses.ts'
import { CLASS_FEATURE } from '../shader/classWords.ts'
import { FEATURE_CLASS_KEYS } from '../shader/materialClass.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

test('a cutout or a graph class opens the seed, a voxel class the voxel slots, each while it stays', () => {
  const presentClasses = createPresentClasses()
  const rt = { vis: { presentClasses } } as unknown as WebgpuPagesRuntime
  const read = () => [cutoutsPresent(rt), voxelsPresent(rt)]
  const cutout = CLASS_FEATURE.HAS_UV | CLASS_FEATURE.HAS_MASK
  noteClass(presentClasses, CLASS_FEATURE.HAS_UV, 1)
  assert.deepEqual(read(), [false, false], 'an opaque class opens neither')
  noteClass(presentClasses, cutout, 1)
  assert.deepEqual(read(), [true, false])
  noteClass(presentClasses, CLASS_FEATURE.VOXEL, 1)
  assert.deepEqual(read(), [true, true])
  noteClass(presentClasses, cutout, -1)
  assert.deepEqual(read(), [false, true], 'the cutout class gone, the seed closes')
  noteClass(presentClasses, FEATURE_CLASS_KEYS, 1)
  assert.deepEqual(read(), [true, true], 'a graph class may cut: the seed opens')
})
