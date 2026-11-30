import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { isUnitTest, unfinishedSkipFlags } from './unit-tests.ts'
import { namedExactly, UNFINISHED_TESTS, unfinishedOf } from './unfinished-tests.ts'

test('a test is named exactly: its pattern matches its name and no other, whatever signs it holds', () => {
  const name = 'its grip (170 N) opens at 0.5 s, `rise.give` ×2 [a|b]: a sole’s end? up/down + $1'
  const pattern = new RegExp(namedExactly(name))
  assert.ok(pattern.test(name))
  assert.ok(!pattern.test(`${name}, and more`), 'not a longer name')
  assert.ok(!pattern.test(`before ${name}`), 'not a name it ends')
  assert.ok(!pattern.test(name.replace('0.5', '015')), 'a point is a point')
})

test('each unfinished test is listed once, under a maintained unit test file that exists', () => {
  const names = Object.values(UNFINISHED_TESTS).flat()
  assert.equal(new Set(names).size, names.length, 'a name listed twice')
  for (const [file, tests] of Object.entries(UNFINISHED_TESTS)) {
    assert.ok(isUnitTest(file) && existsSync(resolve(REPOSITORY_ROOT, file)), file)
    assert.ok(tests.length > 0, `${file} lists nothing`)
  }
})

test('a run leaves out the unfinished tests of the files it runs, and no other', () => {
  const [file, tests] = Object.entries(UNFINISHED_TESTS)[0]
  assert.deepEqual(unfinishedOf([file, file, 'scripts/check/unit-tests.test.ts']), tests)
  assert.deepEqual(
    unfinishedSkipFlags([file]),
    tests.map((name) => `--test-skip-pattern=${namedExactly(name)}`),
  )
  assert.deepEqual(unfinishedSkipFlags(['scripts/check/unit-tests.test.ts']), [])
})
