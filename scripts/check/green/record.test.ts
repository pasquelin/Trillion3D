import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { keepsRecord, leaveGreen, unitTestRuns } from '../unit-tests.ts'
import { UNFINISHED_TESTS } from '../unfinished-tests.ts'
import { checkout, HEAD } from './checkout.fixture.ts'
import { environmentKey } from './inputs.ts'
import { LOG_FOLDER } from './log-lines.ts'
import { readRecord, recordPath } from './record.ts'

// A checkout whose tests are run once; then one thing changes at a time, and the record is asked
// which tests still stand.

const { root, env, write, fill, run, green: greenOf, remove } = checkout()
after(remove)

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
  // Its log ends on half a line, as a killed process leaves it.
  'cut.test.ts': `${HEAD}import { logName } from ${JSON.stringify(import.meta.resolve('./log-lines.ts'))}
test('passes', () => {})
const log = process.env.${LOG_FOLDER} + '/' + logName(process.argv[1])
process.on('exit', () => fs.appendFileSync(log, '["look","con'))`,
  'edited.test.ts': `${HEAD}test('its fixture changes under it', () => {
  fs.readFileSync('fixtures/edited.txt')
  fs.writeFileSync('fixtures/edited.txt', '2')
})`,
  'fixtures/edited.txt': '1',
}
const TESTS = Object.keys(FILES).filter((file) => file.endsWith('.test.ts'))

const green = (under = env) => greenOf(TESTS, under)

before(async () => {
  await fill(FILES)
  run(TESTS)
})

test('a test that ran whole and passed is green; failed, skipped, killed or unknown, never', () => {
  const why = readFileSync(recordPath(root), 'utf8')
  assert.deepEqual(green(), ['reads.test.ts', 'writes.test.ts'], why)
  assert.match(why, /"spawns.test.ts","the process /)
  assert.match(why, /"evals.test.ts","a worker thread nobody watched"/)
  assert.match(why, /"connects.test.ts","a network connection"/)
  assert.match(why, /"cut.test.ts","its process did not end by itself"/)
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
  assert.notEqual(environmentKey(root, env, ['v0.0.0']), key)
  assert.notEqual(environmentKey(root, env, [process.version, '--test-timeout=1']), key)
  assert.deepEqual(green({ ...env, NODE_OPTIONS: '--no-warnings' }), [])
  write('pnpm-lock.yaml', 'one: 2')
  assert.deepEqual(green(), [])
  write('pnpm-lock.yaml', FILES['pnpm-lock.yaml']!)
  assert.equal(environmentKey(root, env), key)
})

test('the CI starts the same command as ever, on every test, and leaves the record alone', () => {
  const files = ['a.test.ts', 'b.test.ts']
  const flags = ['--experimental-strip-types', '--test', '--test-timeout=300000']
  assert.deepEqual(unitTestRuns(files, { CI: 'true' }), [[...flags, ...files]])
  assert.deepEqual(unitTestRuns(files, { TRILLION3D_TEST_SHARD: '2/5' }), [
    [...flags, '--test-shard=2/5', ...files],
  ])
  assert.ok(!keepsRecord({ CI: 'true' }) && !keepsRecord({ TRILLION3D_TEST_SHARD: '2/5' }))
  const record = readFileSync(recordPath(root), 'utf8')
  // Already green, and run all the same.
  assert.match(run(['writes.test.ts'], { ...env, CI: 'true' }).stdout, /pass 1/)
  assert.equal(readFileSync(recordPath(root), 'utf8'), record)
})

test('a test red on inputs it was green on leaves the record, and a line cut short costs itself alone', () => {
  appendFileSync(
    recordPath(root),
    'null\n1\n[]\n["green","reads.test.ts"]\n["took","a"]\n["green","reads.te',
  )
  write('reads.test.ts', `${HEAD}test('fails', () => { throw new Error('no') })`)
  assert.ok(readRecord(recordPath(root)).times.has('reads.test.ts'))
  run(['reads.test.ts'])
  const { tests, times } = readRecord(recordPath(root))
  assert.deepEqual([...tests.keys()], ['writes.test.ts'])
  assert.ok(!times.has('reads.test.ts'), 'its time of before says nothing of the file as it is')
  assert.deepEqual(green(), ['writes.test.ts'])
})

test('a red test is never taken for one left out of another file under the same name', () => {
  const [unfinished, names] = Object.entries(UNFINISHED_TESTS)[0]!
  const same = JSON.stringify(names[0])
  write(
    unfinished,
    `${HEAD}test(${same}, () => { throw new Error('to do') })\ntest('passes', () => {})`,
  )
  write(
    'same.test.ts',
    `${HEAD}test(${same}, () => { throw new Error('no') })\ntest('passes', () => {})`,
  )
  const { passed } = run([unfinished, 'same.test.ts'])
  assert.ok(!passed)
  assert.deepEqual(greenOf([unfinished, 'same.test.ts']), [])
  // Neither ran whole: their time says nothing of the budget.
  const { times } = readRecord(recordPath(root))
  assert.ok(!times.has(unfinished) && !times.has('same.test.ts') && times.has('writes.test.ts'))
})

test('a green test is asked again on demand, and one whose file is gone leaves the record', () => {
  assert.deepEqual(leaveGreen(['writes.test.ts'], new Set(), env, root), [])
  assert.deepEqual(leaveGreen(['writes.test.ts'], new Set(['writes.test.ts']), env, root), [
    'writes.test.ts',
  ])
  rmSync(join(root, 'writes.test.ts'))
  run(['fails.test.ts'])
  const { tests, times } = readRecord(recordPath(root))
  assert.ok(!tests.has('writes.test.ts') && !times.has('writes.test.ts'))
})
