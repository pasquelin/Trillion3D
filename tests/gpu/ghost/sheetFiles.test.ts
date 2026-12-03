// The contact sheets' files (`sheetFiles.ts`), with no GPU: no word, no sheet and no file; a word
// asks the cases its parts begin; a case written twice is one file, the second over the first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sheetFiles } from './sheetFiles.ts'

const SHEET = { width: 2, height: 1, rgba: new Uint8Array(8).fill(255) }

// Mutant: `sheetFiles` answering a writer for an empty word, red.
test('no word, no sheet asked and no file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sheets-'))
  try {
    assert.equal(sheetFiles(undefined, dir), null)
    assert.equal(sheetFiles(' , ', dir), null)
    assert.deepEqual(readdirSync(dir), [])
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a word asks the cases its parts begin, and a case written again replaces its file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sheets-'))
  try {
    const files = sheetFiles('object-slow, camera', dir)!
    assert.ok(files.asks('object-slow-60') && files.asks('camera-normal-12'))
    assert.ok(!files.asks('object-normal-12') && !files.asks('both-slow-12'))
    assert.ok(sheetFiles('all', dir)!.asks('both-veryFast-120'))
    files.write('object-slow-60', SHEET)
    files.write('object-slow-60', SHEET)
    assert.deepEqual(readdirSync(dir), ['object-slow-60.sheet.png'])
    assert.equal(files.written().files, 1)
    assert.ok(files.written().bytes > 0)
  } finally {
    rmSync(dir, { recursive: true })
  }
})
