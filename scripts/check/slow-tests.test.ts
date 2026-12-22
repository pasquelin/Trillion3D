import assert from 'node:assert/strict'
import { test } from 'node:test'
import { repositoryFiles } from '../git/repository-files.ts'
import {
  budgetFaults,
  leaveSlow,
  listFaults,
  readSlowTests,
  SLOW_TESTS_LIST,
} from './slow-tests.ts'
import { isUnitTest } from './unit-tests.ts'

const took = (cpuMs: number, wallMs = cpuMs) => ({ cpuMs, wallMs })

test('a slow test is left to the CI, unless the branch changed that very file', () => {
  const selected = ['a.test.ts', 'slow.test.ts', 'slower.test.ts']
  const slow = ['other.test.ts', 'slow.test.ts', 'slower.test.ts']
  assert.deepEqual(leaveSlow(selected, new Set(['a.ts', 'slower.test.ts']), slow), {
    run: ['a.test.ts', 'slower.test.ts'],
    left: ['slow.test.ts'],
  })
})

test('a file far above the budget is refused unless listed, and load alone never refuses one', () => {
  const slow = ['listed.test.ts']
  const faults = (file: string, cpuMs: number, wallMs?: number) => [
    ...budgetFaults([file], new Map([[file, took(cpuMs, wallMs)]]), slow).values(),
  ]
  assert.match(faults('new.test.ts', 16_000).join(), /new\.test\.ts takes 16\.0 s of processor/)
  assert.deepEqual(faults('listed.test.ts', 16_000), [])
  // A machine so loaded that a second of work lasts five minutes, on its slowest cores.
  assert.deepEqual(faults('new.test.ts', 3_000, 300_000), [])
})

test('a listed file seen under the budget from start to end leaves the list', () => {
  const faults = (wallMs: number) => [
    ...budgetFaults(['listed.test.ts'], new Map([['listed.test.ts', took(100, wallMs)]]), [
      'listed.test.ts',
    ]).values(),
  ]
  assert.match(faults(4_000).join(), /listed\.test\.ts takes 4\.0 s, under the budget/)
  // It waits or runs other programs: its own processor time says nothing.
  assert.deepEqual(faults(6_000), [])
})

test('the list only shrinks: a new name is refused, a moved file keeps its place', () => {
  const isTest = (file: string) => file !== 'gone.test.ts'
  assert.deepEqual(listFaults(['a.test.ts'], ['a.test.ts', 'b.test.ts'], isTest), [])
  assert.match(
    listFaults(['a.test.ts', 'c.test.ts'], ['a.test.ts', 'b.test.ts'], isTest).join(),
    /c\.test\.ts: the list only shrinks/,
  )
  const base = ['a.test.ts', 'gone.test.ts']
  const moved = new Map([['c.test.ts', 'gone.test.ts']])
  assert.deepEqual(listFaults(['a.test.ts', 'c.test.ts'], base, isTest, moved), [])
  // A test deleted makes no room for another.
  assert.match(
    listFaults(['a.test.ts', 'c.test.ts'], base, isTest).join(),
    /c\.test\.ts: the list only shrinks/,
  )
  assert.match(listFaults(['gone.test.ts'], null, isTest).join(), /no test file any more/)
  assert.match(listFaults(['b.test.ts', 'a.test.ts'], null, isTest).join(), /not in order/)
})

test(`${SLOW_TESTS_LIST} names test files of the repository, in order`, () => {
  const tests = new Set(repositoryFiles()!.filter(isUnitTest))
  assert.deepEqual(
    listFaults(readSlowTests(), null, (file) => tests.has(file)),
    [],
  )
})
