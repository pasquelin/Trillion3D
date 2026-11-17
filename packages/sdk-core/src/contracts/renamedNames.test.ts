// What the console says of an old name read under its new one (`currentKeys`): each case once, a
// plain rename said already never hiding a later "given too", and nothing said of a value the
// engine leaves out. The names said are this file's process's alone: each test takes its own row.
import test from 'node:test'
import assert from 'node:assert/strict'
import { currentKeys, RENAMED } from './renamedNames.ts'

/** What `console.warn`, mocked as `warned`, was told, in order. */
const saidOf = (warned: { mock: { calls: readonly { arguments: readonly unknown[] }[] } }) =>
  warned.mock.calls.map(({ arguments: [text] }) => String(text))

test('an old name given beside its new one is said so, even once said as a plain rename', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const [old, name] = Object.entries(RENAMED.key)[0]!
  assert.deepEqual(currentKeys({ [old]: 1 }), { [name]: 1 })
  assert.deepEqual(currentKeys({ [old]: 2, [name]: 3 }), { [name]: 3 })
  assert.deepEqual(currentKeys({ [old]: 4, [name]: 5 }), { [name]: 5 })
  assert.deepEqual(saidOf(warned), [
    `[trillion3d] "${old}" is now "${name}": read as "${name}"`,
    `[trillion3d] "${old}" is now "${name}", given too: "${name}" holds and "${old}" is left out`,
  ])
})

test('the value of an old name left out beside its new one is never said renamed', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  assert.deepEqual(currentKeys({ translucencyLighting: 'volume', litFrom: 'lights' }), {
    litFrom: 'lights',
  })
  assert.deepEqual(saidOf(warned), [
    '[trillion3d] "translucencyLighting" is now "litFrom", given too: "litFrom" holds and "translucencyLighting" is left out',
  ])
})
