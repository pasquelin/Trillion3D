import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import {
  familyCosts,
  familyOf,
  levelOfFile,
  oursTiming,
  referenceTiming,
  timingFile,
  timingLevel,
} from './timing.ts'

test('a reference timing is kept a file a quality level, read back by its group and level only', () => {
  assert.deepEqual([timingLevel(3), timingLevel(4), timingLevel(undefined)], ['sg3', 'sg4', ''])
  assert.deepEqual([timingFile('t1a', 'sg3'), timingFile('t1a', '')], ['t1a-sg3.json', 't1a.json'])
  assert.equal(levelOfFile('t1a', 't1a-sg4.json'), 'sg4')
  assert.equal(levelOfFile('t1a', 't1a.json'), '')
  assert.equal(levelOfFile('t1a', 't1ab.json'), null, 'another group')
  assert.equal(levelOfFile('t1a', 't1a-sg4.json.tmp'), null)
})

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** `json` written in a fresh folder; its path. */
function written(json: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'parity-timing-'))
  made.push(dir)
  const file = join(dir, 'file.json')
  writeFileSync(file, JSON.stringify(json))
  return file
}

test('a pass is filed by its stage; the sky’s passes by their label whatever their stage; the rest is other', () => {
  assert.equal(familyOf({ name: 'paged shadow map raster 3', stage: 'shadows' }), 'shadows')
  assert.equal(familyOf({ name: 'view probes trace', stage: 'bounce' }), 'indirect')
  assert.equal(familyOf({ name: 'surface atlas light', stage: 'surfaceAtlas' }), 'indirect')
  assert.equal(familyOf({ name: 'temporal resolve', stage: 'antialiasing' }), 'taa')
  assert.equal(familyOf({ name: 'cloud march', stage: 'effects' }), 'sky')
  assert.equal(familyOf({ name: 'height fog', stage: 'lighting' }), 'sky')
  assert.equal(familyOf({ name: 'page upload', stage: 'uploads' }), 'other')
  assert.deepEqual(
    familyCosts([
      { name: 'paged shadow map raster', stage: 'shadows', median: 1.5 },
      { name: 'paged shadow map project', stage: 'shadows', median: 0.5 },
      { name: 'raster', stage: 'geometry', median: 3 },
    ]),
    { shadows: 2, geometry: 3 },
  )
})

test('our report gives each measured segment’s frame time, families and what the page resolved; a warm-up is left out', () => {
  const resolved = {
    preset: 'auto',
    renderScale: 'auto',
    canvas: '2840x2020',
    drawn: { '1420x1010': 180 },
  }
  const report = written({
    segments: [
      { name: 'home_still warm', measured: false, frame: null, passes: { passes: [] } },
      {
        name: 'home_still',
        measured: true,
        frame: { mean: 21, median: 20, p95: 25, n: 180 },
        passes: { passes: [{ name: 'temporal resolve', stage: 'antialiasing', median: 1.25 }] },
        resolved,
      },
      { name: 'street_still', measured: true, frame: null, passes: { passes: [] } },
    ],
  })
  assert.deepEqual(oursTiming(report), {
    home_still: {
      gpuMs: { mean: 21, median: 20, p95: 25 },
      families: { taa: 1.25 },
      images: 180,
      resolved,
    },
    street_still: { gpuMs: null, families: {}, images: null, resolved: null },
  })
})

test('the compared run’s per-cell file gives its cells; one its parser could not read is left out', () => {
  const file = written({
    map: 't1a',
    cells: {
      home_still: {
        gpuMs: { mean: 30, p50: 29, p95: 40, max: 50 },
        families: { taa: 12 },
        images: 170,
      },
      street_still: { error: '3 of 180 images in the CSV' },
    },
  })
  assert.deepEqual(referenceTiming(file), {
    home_still: { gpuMs: { mean: 30, median: 29, p95: 40 }, families: { taa: 12 }, images: 170 },
  })
})
