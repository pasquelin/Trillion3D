import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import {
  busyCore,
  busyOf,
  camerasOf,
  drawArgs,
  folderOf,
  processesBusy,
  repeatOptions,
  spreadOf,
} from './repeat.ts'

const image = (rgba: number[], width = rgba.length / 4) => ({
  width,
  height: 1,
  rgba: Uint8Array.from(rgba),
})

test('two drawings are held to each other to the bit: the pixels apart and the largest step', () => {
  const a = image([10, 20, 30, 255, 0, 0, 0, 255, 5, 5, 5, 255])
  assert.equal(spreadOf(a, image([...a.rgba])), '0\t0')
  const b = image([10, 21, 30, 255, 0, 0, 4, 255, 5, 5, 5, 0])
  assert.equal(spreadOf(a, b), '2\t4', 'the alpha is no colour')
  assert.equal(spreadOf(a, image([...a.rgba.subarray(4)])), 'resized\tresized')
  assert.equal(spreadOf(a, undefined), 'missing\tmissing')
  assert.equal(spreadOf(undefined, a), 'first missing\tfirst missing')
})

test('the cameras are those of every drawing, the first one included or not', () => {
  const root = mkdtempSync(join(tmpdir(), 'truth-repeat-'))
  try {
    const drawings = ['idle-1', 'idle-2', 'cpu-1'].map((name) => join(root, name))
    for (const [k, dir] of drawings.entries()) {
      mkdirSync(dir)
      writeFileSync(join(dir, 'a.png'), '')
      writeFileSync(join(dir, k === 2 ? 'c.png' : 'b.png'), '')
    }
    writeFileSync(join(drawings[0]!, 'notes.txt'), '')
    assert.deepEqual(camerasOf(drawings), ['a.png', 'b.png', 'c.png'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the times and the loads asked are checked, the usage given back', () => {
  const page = ['page', '--scenario', 's']
  assert.deepEqual(repeatOptions(page), {
    page: 'page',
    scenario: 's',
    times: 5,
    loads: ['idle', 'cpu'],
    flags: [],
  })
  assert.deepEqual(repeatOptions([...page, '--times', '2', '--loads', 'cpu', '--', '--dirty']), {
    page: 'page',
    scenario: 's',
    times: 2,
    loads: ['cpu'],
    flags: ['--dirty'],
  })
  for (const wrong of [
    ['--times', '0'],
    ['--times', '2.5'],
    ['--times', 'two'],
    ['--loads', 'idle,gpu'],
    ['--loads', ''],
    ['--loads', 'idle,idle'],
  ])
    assert.throws(() => repeatOptions([...page, ...wrong]), /^Error: usage: repeat\.ts/)
  assert.throws(() => repeatOptions(['page']), /^Error: usage: repeat\.ts/)
})

test('the processes busy are those past half a core', () => {
  assert.equal(busyOf(' 99.0\n 0.1\n 50.0\n 12.3\n\n'), 2)
})

test('the processes busy are read in the C locale, a decimal point whatever the machine speaks', () => {
  let env: NodeJS.ProcessEnv | undefined
  const busy = processesBusy((_command, _args, options) => {
    env = options.env
    return { stdout: ' 99.0\n 60.0\n 1.0\n' }
  })
  assert.equal(busy, 2)
  assert.equal(env?.LC_ALL, 'C')
})

test('run.ts is handed an absolute truth folder: it runs from the repository root', () => {
  const options = repeatOptions(['page', '--scenario', 's', '--', '--dirty'])
  const args = drawArgs(options, join('out', 'idle-1'))
  const dir = args[args.indexOf('--truth-dir') + 1]!
  assert.ok(isAbsolute(dir), dir)
  assert.equal(dir, resolve('out', 'idle-1'))
  assert.deepEqual(args.slice(1, 4), ['page', '--scenario', 's'])
  assert.equal(args.at(-1), '--dirty')
  const file = drawArgs({ ...options, scenario: join('out', 'views.json') }, 'out')
  assert.equal(file[file.indexOf('--scenario') + 1], resolve('out', 'views.json'), 'its file too')
})

test('a scenario given as a file names its folder by its own name, never by its path', () => {
  assert.equal(folderOf({ page: 'a-page', scenario: 'orbit' }), 'a-page-orbit')
  assert.equal(folderOf({ page: 'a-page', scenario: '/some/where/views.json' }), 'a-page-views')
})

test(
  'a core kept busy turns while its parent lives, and stops by itself once it is another',
  { timeout: 20_000 },
  async () => {
    const mine = spawn(process.execPath, ['-e', busyCore(process.pid)], { stdio: 'ignore' })
    const orphan = spawn(process.execPath, ['-e', busyCore(process.pid + 1)], { stdio: 'ignore' })
    try {
      assert.deepEqual(await once(orphan, 'exit'), [0, null], 'not its parent: it ends')
      assert.equal(mine.exitCode, null, 'its parent: it turns still')
    } finally {
      mine.kill()
      orphan.kill()
    }
  },
)
