// What a run's plays read beyond their engine is fixed once (#1598): the scenario written once and
// read from there by every play, each side's bench scene its own tree's, and a page edited while the
// run plays refused by name.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readScenario } from './scenario.ts'
import { frozenScenario, sidePage, withScenario } from './runInputs.ts'

/** A tree of the bench holding the scene `walk` as `html`, named by `commit`. */
function tree(t: TestContext, commit: string, html: string) {
  const root = mkdtempSync(join(tmpdir(), 'inputs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'bench', 'kit', 'scenes'), { recursive: true })
  writeFileSync(join(root, 'bench', 'kit', 'scenes', 'walk.html'), html)
  return { root, commit, subject: 's', dirty: [] as string[] }
}

test('the scenario is written once and every play reads it from there, whatever its source becomes', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'inputs-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const source = join(dir, 'walk.json')
  writeFileSync(source, JSON.stringify({ name: 'walk', segments: [{ name: 'a', frames: 4 }] }))
  const { file, line } = frozenScenario(readScenario(source), source, join(dir, 'run'))
  writeFileSync(source, JSON.stringify({ name: 'walk', segments: [{ name: 'a', frames: 9 }] }))
  assert.equal(readScenario(file).segments[0].frames, 4, 'the scenario as the run read it')
  assert.match(
    line,
    /^scenario walk: from .*walk\.json, read once, played from .*run-scenario\.json$/,
  )
  assert.deepEqual(withScenario(['walk', '--scenario', 'world', '--repeat', '3'], file), [
    'walk',
    '--repeat',
    '3',
    '--scenario',
    file,
  ])
  assert.deepEqual(withScenario(['--scenario=world'], file), ['--scenario', file])
  assert.ok(readFileSync(file, 'utf8').includes('"frames": 4'))
})

test('each side plays its own tree’s scene, and a page edited while the run plays is refused by name', (t) => {
  const a = sidePage('walk', tree(t, 'aaaaaaaaaaaa', '<p>a</p>'))
  const b = sidePage('walk', tree(t, 'bbbbbbbbbbbb', '<p>b</p>'))
  assert.notEqual(a.file, b.file)
  assert.equal(readFileSync(b.file, 'utf8'), '<p>b</p>')
  assert.match(a.line, /\(aaaaaaaaaa\), sha-256 [0-9a-f]{16}$/)
  a.check()
  writeFileSync(a.file, '<p>edited</p>')
  assert.throws(() => a.check(), /^Error: BENCH_INPUT_MOVED: the page .*walk\.html changed/)
  b.check()
})
