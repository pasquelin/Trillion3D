// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { ensureGroundClipmap, followEye, followWrites } from './groundClipmap.ts'
import { clipmapDevice, hillsTerrain } from './groundClipmap.fixture.ts'

// A still eye over an unwritten terrain, at every frame: the clipmap found again, nothing sent, nothing made.
test('a still eye over an unwritten terrain allocates nothing', () => {
  const { device, fake } = clipmapDevice(),
    data = hillsTerrain(),
    gpu = {}
  followEye(ensureGroundClipmap(device, data, 1, gpu), 24, 24)
  const writes = fake.textureWrites.length + fake.writes.length
  let moved = 0
  const bytes = grown(() => {
    const clip = ensureGroundClipmap(device, data, 1, gpu)
    if (followEye(clip, 24.05, 24.3) || followWrites(clip)) moved++
  }, [ensureGroundClipmap, followEye, followWrites])
  assert.equal(moved, 0)
  assert.equal(fake.textureWrites.length + fake.writes.length, writes, 'nothing sent')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
