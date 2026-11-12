// Every rule table holds its fields in the order its source writes them (`rule-tables.ts`): each a
// rule under its own field (`rulesOf` refuses any other key at compile time), none a whole number,
// which JavaScript would put first, none written twice, which JavaScript would keep at its first
// place — and each table a module exports, read at run time, lists its keys in that written order.
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { ruleTables, tableProblems, writtenKeys } from './rule-tables.ts'

const tables = ruleTables()

test('every table is written by field, its keys whole words, each written once', () => {
  assert.ok(tables.length > 100, `${tables.length} tables`)
  assert.deepEqual(tableProblems(tables), [])
})

test('each table a module exports lists its keys in the order they are written', async () => {
  const exported = tables.filter((table) => table.exported && table.takes === 'object')
  assert.ok(exported.length > 50, `${exported.length} exported tables`)
  for (const table of exported) {
    const module = (await import(pathToFileURL(join(REPOSITORY_ROOT, table.file)).href)) as Record<
      string,
      object
    >
    const made = module[table.name!]
    assert.ok(made, `${table.file}: ${table.name} is exported`)
    assert.deepEqual(Object.keys(made), writtenKeys(tables, table), `${table.file}: ${table.name}`)
  }
})

test('a list, a key unlike its field, a whole number and a key written twice are each told', () => {
  const text = `
    const SUB = rulesOf({ b: flag('b', true) })
    export const GOOD = rulesOf({ a: number('a', 1, R), ...SUB })
    export const LISTED = rulesOf([flag('c', true)])
    export const WRONG = rulesOf({ d: flag('e', true) })
    export const NUMBERED = rulesOf({ 7: flag('7', true) })
    export const TWICE = rulesOf({ b: flag('b', false), ...SUB })
    export const LOST = rulesOf({ ...NOWHERE })`
  const problems = tableProblems(ruleTables([{ file: 'fixture.ts', text }]))
  assert.deepEqual(problems, [
    'fixture.ts:4: rulesOf takes a list',
    'fixture.ts:5: d holds the rule of e',
    'fixture.ts:6: 7 is a whole number',
    'fixture.ts:7: b is written twice',
    'fixture.ts:8: ...NOWHERE? names no table',
  ])
  const good = ruleTables([{ file: 'fixture.ts', text }]).find((table) => table.name === 'GOOD')!
  assert.deepEqual(writtenKeys(ruleTables([{ file: 'fixture.ts', text }]), good), ['a', 'b'])
})
