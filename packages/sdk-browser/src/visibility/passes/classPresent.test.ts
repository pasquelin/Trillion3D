// What the resident clusters' classes open: the voxel slots where a voxel class is resident, the
// hardware depth's seed of the software raster's plane where a class's rows may cut their pixels out
// — a cutout's (`HAS_MASK`), a graph's whose features hold it —, each while such a class stays.
// Defect this test catches: the seed's gate read off another feature, opened by a graph class whose
// rows cut nothing (a full-image dispatch every drawn frame for nothing), left closed for a graph
// over masked rows, or kept from a listing of the classes the scene has left.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutoutsPresent, voxelsPresent } from './slotWalk.ts'
import { createPresentClasses, noteClass } from '../../gpu/core/presentClasses.ts'
import { CLASS_FEATURE } from '../shader/classWords.ts'
import { FEATURE_CLASS_KEYS } from '../shader/materialClass.ts'
import { graphClassKey } from '../../materials/graph/surfaceClasses.ts'
import { textured } from '../../materials/graph/texturedGraph.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

test('a class whose rows may cut opens the seed, a voxel class the voxel slots, each while it stays', () => {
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
  // One program worn on opaque rows and on masked ones (a surface of an alpha test): two classes.
  const program = textured()
  const opaque = graphClassKey(program, CLASS_FEATURE.HAS_UV)!,
    masked = graphClassKey(program, cutout)!
  assert.ok(opaque >= FEATURE_CLASS_KEYS && masked >= FEATURE_CLASS_KEYS, 'classes of the graph')
  noteClass(presentClasses, opaque, 1)
  assert.deepEqual(read(), [false, true], 'a graph whose rows cut nothing leaves the seed closed')
  noteClass(presentClasses, masked, 1)
  assert.deepEqual(read(), [true, true], 'a graph over masked rows opens it')
  noteClass(presentClasses, masked, -1)
  assert.deepEqual(read(), [false, true])
})
