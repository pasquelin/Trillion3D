// The zip a capture downloads: files stored as they are, each with its CRC-32, read back by any
// unzip; past 4 GiB with the 64-bit extension (ZIP64), forced here at 0 bytes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { crc32 as zlibCrc32 } from 'node:zlib'
import { crc32 } from '../../../../../sdk-core/src/runtime/crc32.ts'
import { zip } from './zip.ts'

test('the CRC-32 is the IEEE one', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  // Eight bytes a step, the last ones one by one: as zlib's over any length.
  const bytes = Uint8Array.from({ length: 100_003 }, (_, k) => (k * 2_654_435_761) >>> 24)
  for (const length of [0, 1, 7, 8, 9, 100_003])
    assert.equal(
      crc32(bytes.subarray(0, length)),
      zlibCrc32(bytes.subarray(0, length)),
      `${length}`,
    )
})

test('a zip names its files in order, and ends with the directory of them', async () => {
  const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]),
    json = new TextEncoder().encode('{"image":42}')
  const bytes = new Uint8Array(
    await (
      await zip([
        { name: 'trillion3d-42.png', bytes: png },
        { name: 'trillion3d-42.json', bytes: new Blob([json]) },
      ])
    ).arrayBuffer(),
  )
  const view = new DataView(bytes.buffer)
  assert.equal(view.getUint32(0, true), 0x04034b50, 'a local header first')
  const end = bytes.length - 22
  assert.equal(view.getUint32(end, true), 0x06054b50, 'the end of the directory last')
  assert.equal(view.getUint16(end + 10, true), 2, 'two files')
  const directory = view.getUint32(end + 16, true)
  assert.equal(view.getUint32(directory, true), 0x02014b50)
  const name = new TextDecoder().decode(bytes.subarray(directory + 46, directory + 46 + 17))
  assert.equal(name, 'trillion3d-42.png')
})

test('a zip past 4 GiB says its sizes and offsets in the 64-bit extension, its end pointing at it', async () => {
  const files = [
    { name: 'a.png', bytes: new Blob([new Uint8Array([1, 2, 3])]) },
    { name: 'b.json', bytes: new Blob(['{}']) },
  ]
  const bytes = new Uint8Array(await (await zip(files, 0)).arrayBuffer())
  const view = new DataView(bytes.buffer)
  assert.equal(view.getUint16(4, true), 45, 'version 4.5 needed')
  assert.equal(view.getUint32(18, true), 0xffffffff, 'the size in the extension')
  assert.equal(view.getUint16(28, true), 20, 'the extension: tag, length, two sizes')
  assert.equal(view.getUint16(26 + 4 + 5, true), 1, 'its tag')
  assert.equal(Number(view.getBigUint64(26 + 4 + 5 + 4, true)), 3)
  const end = bytes.length - 22
  assert.equal(view.getUint32(end, true), 0x06054b50)
  assert.equal(view.getUint32(end + 16, true), 0xffffffff, 'the directory found by the locator')
  const locator = end - 20
  assert.equal(view.getUint32(locator, true), 0x07064b50)
  const end64 = Number(view.getBigUint64(locator + 8, true))
  assert.equal(view.getUint32(end64, true), 0x06064b50)
  assert.equal(Number(view.getBigUint64(end64 + 32, true)), 2, 'two files')
  const directory = Number(view.getBigUint64(end64 + 48, true))
  assert.equal(view.getUint32(directory, true), 0x02014b50)
  assert.equal(view.getUint32(directory + 42, true), 0xffffffff, 'its offset in the extension')
  const extra = directory + 46 + 5
  assert.equal(Number(view.getBigUint64(extra + 4 + 16, true)), 0, 'the first file at 0')
})
