import assert from 'node:assert/strict'
import { chmodSync, readFileSync, rmSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { checkout, HEAD } from './checkout.fixture.ts'
import { recordPath } from './record.ts'

// The ways a test reads something without a plain look at a path of its own: each is run once,
// then what it read changes. It must run again, whether the watcher followed the read (`green`
// before the change) or gave it up as unknown.

const { root, env, write, fill, run, green, remove } = checkout()
after(remove)

const FRESH = "const own = fs.mkdtempSync(os.tmpdir() + '/green-own-')\n"
const END = '\nfs.rmSync(own, { recursive: true })'

interface Case {
  body: string
  /** The file whose text changes, `NAME=value` for a variable, `+x` for a mode,
   *  `touched` for its times alone; none where the test
   *  must not be green at all. */
  changes?: string
  /** Whether the watcher follows it: green before the change. */
  followed?: boolean
}

const CASES: Readonly<Record<string, Case>> = {
  'a link in a fresh folder, to a file': {
    body: `${FRESH}fs.symlinkSync(path.resolve('in/link'), own + '/l'); fs.readFileSync(own + '/l')${END}`,
    ...{ changes: 'in/link', followed: true },
  },
  'a relative link in a fresh folder, to a folder': {
    body: `${FRESH}fs.symlinkSync(path.relative(fs.realpathSync(own), fs.realpathSync('in')), own + '/l')
fs.readFileSync(own + '/l/folder')${END}`,
    ...{ changes: 'in/folder', followed: true },
  },
  'a link renamed in a fresh folder': {
    body: `${FRESH}fs.symlinkSync(path.resolve('in/renamed'), own + '/l'); fs.renameSync(own + '/l', own + '/m')
fs.readFileSync(own + '/m')${END}`,
    ...{ changes: 'in/renamed', followed: true },
  },
  'a link made in a folder of the checkout': {
    body: `fs.symlinkSync(path.resolve('in/outside'), 'in/l'); fs.readFileSync('in/l'); fs.rmSync('in/l')`,
    changes: 'in/outside',
  },
  'the names of a folder made again though it was there': {
    body: `fs.mkdirSync('kept', { recursive: true }); fs.writeFileSync('kept/own', '1'); fs.readdirSync('kept')`,
    changes: 'kept/other',
  },
  'the names of a folder copied into': {
    body: `fs.cpSync('in/copied', 'filled', { recursive: true }); fs.readdirSync('filled')`,
    changes: 'filled/other',
  },
  'whether a file removed was there': {
    body: `fs.rmSync('in/removed', { force: true })`,
    changes: 'in/removed',
  },
  'a file its thread writes after it was read': {
    body: `fs.readFileSync('in/thread')
await new Promise((done) => new Worker(new URL('./writer.ts', import.meta.url)).on('exit', done))`,
    changes: 'in/thread',
  },
  'process.loadEnvFile': {
    body: `process.loadEnvFile('in/variables')`,
    ...{ changes: 'in/variables', followed: true },
  },
  'a path given as bytes': {
    body: `fs.readFileSync(new Uint8Array(Buffer.from('in/bytes')))`,
    ...{ changes: 'in/bytes', followed: true },
  },
  'the times of an open file': {
    body: `const file = fs.openSync('in/times'); fs.fstatSync(file); fs.closeSync(file)`,
    ...{ changes: 'in/times touched', followed: true },
  },
  'what may be done with a file': {
    body: `try { fs.accessSync('in/mode', fs.constants.X_OK) } catch {}`,
    ...{ changes: 'in/mode +x', followed: true },
  },
  'os.homedir, by its name': { body: 'homedir()', changes: 'HOME=/x', followed: true },
  'os.tmpdir': { body: 'os.tmpdir()', changes: 'TMPDIR=/x', followed: true },
  'a database, by process.getBuiltinModule': {
    body: `process.getBuiltinModule('sqlite')`,
  },
  'a database, by require': { body: `createRequire(import.meta.url)('node:sqlite')` },
  'process.binding': { body: `process.binding('fs')` },
  'a datagram': { body: `(await import('node:dgram')).createSocket('udp4').close()` },
  'the free memory': { body: 'os.freemem()' },
}
const NAMES = Object.keys(CASES)
const fileOf = (name: string) => `case-${NAMES.indexOf(name)}.test.ts`

before(async () => {
  const head = `${HEAD}import os, { homedir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { Worker } from 'node:worker_threads'
`
  const read = NAMES.flatMap((name) => /^in\/\w+/.exec(CASES[name]!.changes ?? '')?.[0] ?? [])
  await fill({
    ...{ 'pnpm-lock.yaml': '', 'kept/old': '', 'filled/old': '', 'in/copied/one': '' },
    'writer.ts': "import fs from 'node:fs'\nfs.writeFileSync('in/thread', 'A=1')",
    ...Object.fromEntries(read.map((file) => [file, 'A=1'])),
    ...Object.fromEntries(
      NAMES.map((name) => [
        fileOf(name),
        `${head}test('reads', async () => {\n${CASES[name]!.body}\n})`,
      ]),
    ),
  })
  const { stdout, passed } = run(NAMES.map(fileOf))
  assert.ok(passed, stdout)
})

for (const name of NAMES)
  test(`what a test reads runs it again once changed: ${name}`, () => {
    const { changes, followed = false } = CASES[name]!
    const file = fileOf(name)
    const why = readFileSync(recordPath(root), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('["not green"'))
      .find((line) => line.includes(`"${file}"`))
    assert.deepEqual(green([file]), followed ? [file] : [], why)
    if (!changes) return
    const [, variable, value] = /^(\w+)=(.*)$/.exec(changes) ?? []
    if (variable) return assert.deepEqual(green([file], { ...env, [variable]: value }), [])
    if (changes.endsWith(' +x')) chmodSync(join(root, changes.slice(0, -3)), 0o755)
    else if (changes.endsWith(' touched')) utimesSync(join(root, changes.slice(0, -8)), 1, 1)
    else {
      rmSync(join(root, changes), { force: true })
      write(changes, 'A=2')
    }
    assert.deepEqual(green([file]), [])
  })
