// A frame of the sparse volumes' file reads the same wherever it lies in the file: in place where it
// starts on a word — its tables views of the file's own bytes, no copy beside them —, copied alone
// where it does not.
import assert from 'node:assert/strict'
import test from 'node:test'
import { parseSparseVolumeFrame } from './sparseVolumeFile.ts'

/** The words of a frame of one page and one tile of an 8-bit texture, eight bytes of tile data. */
function frameWords() {
  const head = new Uint32Array(36)
  head.set([0x4654_5653, 1, 0, 1, 1, 1])
  head.set([16, 16, 16, 0, 0, 0, 16, 16, 16, 1, 1, 1, 0, 0, 0, 1, 1, 1], 6)
  head.set([1, 0], 24)
  new Float32Array(head.buffer, 26 * 4, 8).set([0.25, 0, 0, 1, 0, 0, 0, 0])
  head[34] = 8
  // The mip's pages, the page's coordinate, tile and parent, the tiles' offsets, the voxel counts.
  const tables = Uint32Array.of(0, 1, 0, 1, 0, 0, 8, 3)
  const data = Uint32Array.of(0x0403_0201, 0x0807_0605)
  return Uint8Array.from([
    ...new Uint8Array(head.buffer),
    ...new Uint8Array(tables.buffer),
    ...new Uint8Array(data.buffer),
  ])
}

/** The frame's bytes lying at `offset` in a file of their own. */
function lyingAt(offset: number) {
  const frame = frameWords()
  const file = new Uint8Array(offset + frame.length)
  file.set(frame, offset)
  return file.subarray(offset)
}

test('a frame starting on a word is read in place, one that does not is copied, both alike', () => {
  const aligned = lyingAt(4)
  const unaligned = lyingAt(1)
  const inPlace = parseSparseVolumeFrame(aligned)
  const copied = parseSparseVolumeFrame(unaligned)
  assert.deepEqual(inPlace, copied, 'the same frame read')
  assert.deepEqual(inPlace.fallback[0], Float32Array.of(0.25, 0, 0, 1))
  assert.deepEqual([...inPlace.tileOffsets], [0, 8])
  assert.deepEqual([...inPlace.data], [1, 2, 3, 4, 5, 6, 7, 8])
  assert.equal(inPlace.coords.buffer, aligned.buffer, 'its tables, views of the file')
  assert.notEqual(copied.coords.buffer, unaligned.buffer, 'a word view of its own')
})
