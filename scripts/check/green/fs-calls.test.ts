import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { effectsOf } from './fs-calls.ts'

test('every function of this Node.js’s `node:fs` is told, but those that follow a path nobody can', () => {
  const calls = (api: object) =>
    Object.entries(api).flatMap(([name, value]) =>
      typeof value === 'function' && !/^[A-Z]/.test(name) ? [name] : [],
    )
  const unknown = [...calls(fs), ...calls(fs.promises)].filter(
    (name) => !effectsOf(name, ['a', 'b']),
  )
  // A test that calls one of these is never recorded green.
  assert.deepEqual([...new Set(unknown)].sort(), [
    'glob',
    'globSync',
    'statfs',
    'statfsSync',
    'watch',
    'watchFile',
  ])
})

test('a call tells what it learns of a file before what it makes of it', () => {
  assert.deepEqual(effectsOf('readFileSync', ['a']), [['look', 'content', 'a']])
  assert.deepEqual(effectsOf('writeFileSync', ['a', '']), [['made', 'a']])
  assert.deepEqual(effectsOf('writeFile', ['a', '', { flag: 'wx' }]), [
    ['look', 'exists', 'a'],
    ['made', 'a'],
  ])
  assert.deepEqual(effectsOf('appendFile', ['a']), [
    ['look', 'content', 'a'],
    ['look', 'stat', 'a'],
    ['made', 'a'],
  ])
  assert.deepEqual(effectsOf('open', ['a', () => {}]), [
    ['look', 'content', 'a'],
    ['look', 'stat', 'a'],
  ])
  assert.deepEqual(effectsOf('openSync', ['a', 'r+']), [
    ['look', 'content', 'a'],
    ['look', 'stat', 'a'],
    ['made', 'a'],
  ])
  assert.equal(effectsOf('openSync', ['a', 2]), null)
  assert.deepEqual(effectsOf('mkdir', ['a', { recursive: true }]), [
    ['look', 'exists', 'a'],
    ['made', 'a'],
  ])
  assert.deepEqual(effectsOf('symlinkSync', ['a', 'b']), [['look', 'exists', 'b']])
  assert.deepEqual(effectsOf('readdirSync', ['a', { recursive: true }]), [['look', 'tree', 'a']])
  assert.equal(effectsOf('glob', ['a']), null)
})
