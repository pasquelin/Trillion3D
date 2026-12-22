import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { keepsRecord, unitTestArgs } from '../unit-tests.ts'
import { environmentKey } from './inputs.ts'
import { LOG_FOLDER } from './log-lines.ts'
import { greenAmong, readRecord, recordPath } from './record.ts'

// A small checkout of its own, whose tests are run once, really, by the command `check:changed`
// uses; then one thing changes at a time, and the record is asked which tests still stand.

const root = realpathSync(mkdtempSync(join(tmpdir(), 'green-record-')))
after(() => rmSync(root, { recursive: true, force: true }))

const HEAD = "import { test } from 'node:test'\nimport fs from 'node:fs'\n"
const FILES: Record<string, string> = {
  'pnpm-lock.yaml': 'one: 1',
  'node_modules/tool/index.js': '',
  'src/part.ts': 'export const part = 1',
  'src/index.ts': "export { part } from './part.ts'",
  'src/late.ts': 'export const late = 1',
  'fixtures/scene.json': '1',
  'fixtures/thread.txt': '1',
  'fixtures/listed/one.txt': '',
  'thread.ts': "import fs from 'node:fs'\nfs.readFileSync('fixtures/thread.txt')",
  // Through a barrel, by a dynamic import, from a fixture, a folder's names, a variable, a thread.
  'reads.test.ts': `${HEAD}import { Worker } from 'node:worker_threads'
import './src/index.ts'
import { readFile } from 'node:fs/promises'
test('reads', async () => {
  await import('./src/late.ts')
  await readFile('fixtures/scene.json')
  fs.readdirSync('fixtures/listed')
  fs.existsSync('fixtures/absent.txt')
  void process.env.GREEN_TEST_SETTING
  await new Promise((done) => new Worker(new URL('./thread.ts', import.meta.url)).on('exit', done))
})`,
  'writes.test.ts': `${HEAD}test('reads back what it wrote', () => {
  const folder = fs.mkdtempSync(${JSON.stringify(join(root, 'made-'))})
  fs.writeFileSync(folder + '/a', '1')
  fs.readFileSync(folder + '/a')
  fs.rmSync(folder, { recursive: true })
})`,
  'fails.test.ts': `${HEAD}test('passes', () => {})\ntest('fails', () => { throw new Error('no') })`,
  'skips.test.ts': `${HEAD}test('passes', () => {})\ntest('is skipped', { skip: true }, () => {})`,
  'todo.test.ts': `${HEAD}test('passes', () => {})\ntest('is to do', { todo: true }, () => {})`,
  'killed.test.ts': `${HEAD}test('passes', () => {})\ntest('dies', () => process.kill(process.pid, 'SIGKILL'))`,
  'exits.test.ts': `${HEAD}test('passes', () => {})\nprocess.on('exit', () => { process.exitCode = 3 })`,
  'spawns.test.ts': `${HEAD}import { execFileSync } from 'node:child_process'
test('asks another program', () => { execFileSync(process.execPath, ['--version']) })`,
  'evals.test.ts': `${HEAD}import { Worker } from 'node:worker_threads'
test('runs a text as a thread', () =>
  new Promise((done) => new Worker('', { eval: true }).on('exit', done)))`,
  'connects.test.ts': `${HEAD}import http from 'node:http'
test('asks a server', async () => {
  const server = http.createServer((_, answer) => answer.end())
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  await fetch('http://127.0.0.1:' + server.address().port).then((answer) => answer.text())
  server.closeAllConnections()
  server.close()
})`,
  'edited.test.ts': `${HEAD}test('its fixture changes under it', () => {
  fs.readFileSync('fixtures/edited.txt')
  fs.writeFileSync('fixtures/edited.txt', '2')
})`,
  'fixtures/edited.txt': '1',
}
const TESTS = Object.keys(FILES).filter((file) => file.endsWith('.test.ts'))

const write = (file: string, text: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}

const env: NodeJS.ProcessEnv = { ...process.env, TRILLION3D_TEST_CONCURRENCY: '4' }
// This test is itself run by `node --test`, watched or not, on a machine or on the CI.
for (const name of ['CI', 'TRILLION3D_TEST_SHARD', 'NODE_TEST_CONTEXT', LOG_FOLDER])
  delete env[name]

const run = (tests: readonly string[], under = env) => {
  const logs = mkdtempSync(join(root, 'logs-'))
  const args = unitTestArgs(tests, under)
  const { stdout } = spawnSync(process.execPath, args, {
    cwd: root,
    env: { ...under, [LOG_FOLDER]: logs },
    encoding: 'utf8',
  })
  return stdout
}
const green = (under = env) => [...greenAmong(root, TESTS, under)].sort()

before(async () => {
  for (const [file, text] of Object.entries(FILES)) write(file, text)
  // A file written as a run begins counts as changed under it.
  await delay(200)
  run(TESTS)
})

test('a test that ran whole and passed is green; failed, skipped, killed or unknown, never', () => {
  const why = readFileSync(recordPath(root), 'utf8')
  assert.deepEqual(green(), ['reads.test.ts', 'writes.test.ts'], why)
  assert.match(why, /"spawns.test.ts","the process /)
  assert.match(why, /"evals.test.ts","a worker thread nobody watched"/)
  assert.match(why, /"connects.test.ts","a network connection"/)
  assert.match(why, /"edited.test.ts","changed as it ran: content .*edited.txt"/)
})

test('a change of any input makes the test run again, and its return makes it green again', () => {
  const inputs = [
    'reads.test.ts',
    'src/index.ts',
    'src/part.ts',
    'src/late.ts',
    'fixtures/scene.json',
    'fixtures/thread.txt',
    'thread.ts',
  ]
  for (const file of inputs) {
    write(file, `${FILES[file]}\n`)
    assert.deepEqual(green(), ['writes.test.ts'], file)
    write(file, FILES[file]!)
    assert.deepEqual(green(), ['reads.test.ts', 'writes.test.ts'], file)
  }
  for (const file of ['fixtures/listed/two.txt', 'fixtures/absent.txt', 'src/package.json']) {
    write(file, '{}')
    assert.deepEqual(green(), ['writes.test.ts'], file)
    rmSync(join(root, file))
  }
  assert.deepEqual(green({ ...env, GREEN_TEST_SETTING: '1' }), ['writes.test.ts'])
})

test('another Node.js, lockfile or Node.js option makes every test run again', () => {
  const key = environmentKey(root, env)
  assert.notEqual(environmentKey(root, env, 'v0.0.0'), key)
  assert.deepEqual(green({ ...env, NODE_OPTIONS: '--no-warnings' }), [])
  write('pnpm-lock.yaml', 'one: 2')
  assert.deepEqual(green(), [])
  write('pnpm-lock.yaml', FILES['pnpm-lock.yaml']!)
  assert.equal(environmentKey(root, env), key)
})

test('the CI starts the same command as ever, on every test, and leaves the record alone', () => {
  const files = ['a.test.ts', 'b.test.ts']
  const flags = ['--experimental-strip-types', '--test', '--test-timeout=300000']
  assert.deepEqual(unitTestArgs(files, { CI: 'true' }), [...flags, ...files])
  assert.deepEqual(unitTestArgs(files, { TRILLION3D_TEST_SHARD: '2/5' }), [
    ...flags,
    '--test-shard=2/5',
    ...files,
  ])
  assert.ok(!keepsRecord({ CI: 'true' }) && !keepsRecord({ TRILLION3D_TEST_SHARD: '2/5' }))
  const record = readFileSync(recordPath(root), 'utf8')
  // Already green, and run all the same.
  assert.match(run(['writes.test.ts'], { ...env, CI: 'true' }), /pass 1/)
  assert.equal(readFileSync(recordPath(root), 'utf8'), record)
})

test('a test red on inputs it was green on leaves the record, and a line cut short costs itself alone', () => {
  appendFileSync(recordPath(root), '["green","reads.te')
  write('reads.test.ts', `${HEAD}test('fails', () => { throw new Error('no') })`)
  run(['reads.test.ts'])
  assert.deepEqual([...readRecord(recordPath(root)).tests.keys()], ['writes.test.ts'])
  assert.deepEqual(green(), ['writes.test.ts'])
})
