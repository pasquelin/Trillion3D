import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import { frameTag, oursShots, readMatrix, referenceShots } from './cells.ts'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'parity-cells-'))
  made.push(dir)
  return dir
}

test('the matrix is the file’s cells, groups and views; a file without one is refused', () => {
  const dir = folder()
  const file = join(dir, 'parity-paths.json')
  const cell = { frames: 2, shots: [0], matrix: { group: 'g', tier: 1 }, views: ['final'] }
  writeFileSync(
    file,
    JSON.stringify({
      matrixSchema: 'parity-matrix/1',
      paths: { home: { frames: 300, shots: [299] }, home_still: cell },
      groups: { g: ['home_still'] },
      views: { final: { shots: 'shots', ours: null } },
    }),
  )
  const matrix = readMatrix(file)
  assert.deepEqual(Object.keys(matrix.cells), ['home_still'], 'a path that is no cell is left out')
  assert.equal(matrix.cells.home_still.name, 'home_still')
  assert.deepEqual(matrix.groups, { g: ['home_still'] })
  writeFileSync(file, JSON.stringify({ paths: {} }))
  assert.throws(() => readMatrix(file), /holds no matrix/)
  assert.throws(() => readMatrix(join(dir, 'none.json')), /no parity file/)
})

test('a reference run’s captures are those its layout asked, at their file names', () => {
  const dir = folder()
  writeFileSync(
    join(dir, 'layout.json'),
    JSON.stringify({ map: 't1a', view: 'final', cells: [{ name: 'home_still', shots: [0, 179] }] }),
  )
  const { view, group, shots } = referenceShots(dir)
  assert.deepEqual([view, group], ['final', 't1a'])
  assert.deepEqual(
    [...shots.get('home_still')!],
    [
      [0, join(dir, 'shots', 'home_still_f00000.png')],
      [179, join(dir, 'shots', 'home_still_f00179.png')],
    ],
  )
  assert.equal(frameTag(7), 'f00007')
})

test('our report’s captures are its measured segments’ first play’s, by image number', () => {
  const dir = folder()
  mkdirSync(join(dir, 'out'))
  const report = join(dir, 'out', 'run.json')
  writeFileSync(
    report,
    JSON.stringify({
      segments: [
        { name: 'home_still warm', measured: false, captures: [[]] },
        {
          name: 'home_still',
          measured: true,
          captures: [
            [
              { shot: 'home_still-f00000', path: '/a.png', frame: 0 },
              { shot: 'home_still', path: '/last.png' },
            ],
            [{ shot: 'home_still-f00000', path: '/b.png', frame: 0 }],
          ],
        },
      ],
    }),
  )
  assert.deepEqual([...oursShots(report)], [['home_still', new Map([[0, '/a.png']])]])
})
