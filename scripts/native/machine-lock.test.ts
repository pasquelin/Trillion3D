import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs, { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { lockHolder, processAlive, tryLock } from './machine-lock.ts'
import { lockPath } from './lock.fixture.ts'

/** A machine lock's path in a throwaway folder removed when test `t` ends. */
const machineLock = (t: TestContext) => lockPath(t, 'machine.lock')

// Behaviour: a live holder's lock is never moved nor rewritten; the taker is told who holds it.
test("a live holder's lock is left in place and named", (t) => {
  const path = machineLock(t)
  const live = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'ignore' })
  t.after(() => live.kill())
  writeFileSync(path, JSON.stringify({ pid: live.pid, step: 'build' }))
  const before = readFileSync(path, 'utf8')
  assert.deepEqual(tryLock(path, { pid: process.pid, step: 'test' }, processAlive), {
    holder: { pid: live.pid, step: 'build' },
  })
  assert.equal(readFileSync(path, 'utf8'), before)
})

// Behaviour: a dead holder's lock is taken over; the release frees it once and says so.
test("a dead holder's lock is taken, and released by its new holder alone", (t) => {
  const path = machineLock(t)
  writeFileSync(path, JSON.stringify({ pid: 2 ** 22 + 17, step: 'crashed' }))
  const taken = tryLock(path, { pid: process.pid, step: 'test' }, processAlive)
  assert.ok(taken && 'release' in taken)
  assert.equal(lockHolder(path)?.pid, process.pid)
  writeFileSync(path, JSON.stringify({ pid: 4242, step: 'other' }))
  assert.equal(taken.release(), false)
  assert.equal(lockHolder(path)?.pid, 4242)
  rmSync(path)
  assert.equal(existsSync(path), false)
})

test('a takeover a process died in is forgotten, and one under way is left to its holder', (t) => {
  const path = machineLock(t)
  writeFileSync(path, JSON.stringify({ pid: 2 ** 22 + 17, step: 'crashed' }))
  writeFileSync(`${path}.takeover`, JSON.stringify({ pid: process.ppid }))
  const holder = { pid: process.pid, step: 'test' }
  assert.equal(tryLock(path, holder, processAlive), null, 'under way: not taken yet')
  writeFileSync(`${path}.takeover`, JSON.stringify({ pid: 2 ** 22 + 17 }))
  const taken = tryLock(path, holder, processAlive)
  assert.ok(taken && 'release' in taken, 'its holder is gone: the lock is taken over')
  assert.equal(existsSync(`${path}.takeover`), false)
  taken.release()
})

// Behaviour: between the takeover's read of a released lock and its next step, another process links its own.
test('a lock released before the takeover reads it is not removed: the one linked since holds', (t) => {
  const path = machineLock(t)
  writeFileSync(path, JSON.stringify({ pid: 2 ** 22 + 17, step: 'released' }))
  const read = fs.readFileSync
  t.mock.method(fs, 'readFileSync', (...asked: Parameters<typeof read>) => {
    try {
      return read(...asked)
    } catch (error) {
      if (asked[0] === path)
        writeFileSync(path, JSON.stringify({ pid: process.ppid, step: 'next' }))
      throw error
    }
  })
  syncBuiltinESMExports()
  t.after(() => (t.mock.restoreAll(), syncBuiltinESMExports()))
  const alive = (pid: number) => {
    if (pid === process.ppid) return true
    rmSync(path)
    return false
  }
  assert.deepEqual(tryLock(path, { pid: process.pid, step: 'test' }, alive), {
    holder: { pid: process.ppid, step: 'next' },
  })
})
