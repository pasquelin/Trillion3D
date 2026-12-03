import test from 'node:test'
import assert from 'node:assert/strict'
import { archive } from './package-size.fixture.ts'
import { PACKAGE_SIZE_LIMIT, packageSize, tooLarge } from './package-size.ts'

// Behaviour: the size is what the archive unpacks to — its files' bytes, the size npm reports as
// `unpackedSize` and a CDN weighs —, by folder; a pax header is no file.
test('the size of an archive is the sum of its files, by folder', () => {
  const long = `dist/${'deep/'.repeat(30)}x.js`
  const size = packageSize(
    archive({
      'package.json': 10,
      'dist/a.js': 900,
      'dist/sdk/b.d.ts': 600,
      'dist/sdk/c.js': 400,
      [long]: 7,
    }),
  )
  assert.equal(size.total, 1917)
  assert.deepEqual(size.folders.slice(0, 2), [
    ['dist/sdk', 1000],
    ['dist/a.js', 900],
  ])
  assert.ok(size.folders.some(([folder, bytes]) => folder === 'dist/deep' && bytes === 7))
})

// Behaviour: an archive over the limit is refused by name, with its size and its largest
// folders; one under it is not. The limit stays well under jsDelivr's 150 MB.
test('an archive over the limit is named with its largest folders', () => {
  assert.ok(PACKAGE_SIZE_LIMIT <= 110_000_000)
  const big = archive({ 'dist/sdk-browser/a.js': 3000, 'dist/b.js.map': 2000 })
  assert.equal(tooLarge('trillion3d', big, 6000), null)
  const message = tooLarge('trillion3d', big, 4000)
  assert.match(message ?? '', /^trillion3d unpacks to 5000 bytes, over the limit of 4000 bytes/)
  assert.match(message ?? '', /dist\/sdk-browser 3000 bytes, dist\/b\.js\.map 2000 bytes/)
})
