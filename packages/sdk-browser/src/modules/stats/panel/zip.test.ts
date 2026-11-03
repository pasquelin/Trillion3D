// The zip a snap downloads: files stored as they are, each with its CRC-32, read back by any unzip.
import test from 'node:test'
import assert from 'node:assert/strict'
import { crc32, zip } from './zip.ts'

test('the CRC-32 is the IEEE one', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
})

test('a zip names its files in order, and ends with the directory of them', async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    json = new TextEncoder().encode('{"image":42}')
  const bytes = new Uint8Array(
    await zip([
      { name: 'trillion3d-42.png', bytes: png },
      { name: 'trillion3d-42.json', bytes: json },
    ]).arrayBuffer(),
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
