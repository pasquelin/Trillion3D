// The turns of a world's fresh reads (`cutContent.ts`, `createReadTurns`): the long ones first,
// each kind in the order asked, one that throws failing alone. A scene of hundreds of small meshes
// read its few long ones last: their cuts, the longest, started once every small one was read, and
// its first image waited for them (#1606).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createReadTurns } from './cutContent.ts'

test('a long read asked after short ones passes before those still waiting', async () => {
  const turns = createReadTurns(),
    order: string[] = []
  const read = (name: string, corners?: number) => turns(() => order.push(name), corners)
  await Promise.all([read('a', 300), read('b'), read('c', 90_000), read('d', 48_000)])
  assert.deepEqual(order, ['c', 'd', 'a', 'b'])
})

test('a read that throws fails alone, and the next ones pass', async () => {
  const turns = createReadTurns()
  const refused = turns<number>(() => {
    throw new Error('no triangles')
  })
  const next = turns(async () => 7)
  await assert.rejects(refused, /no triangles/)
  assert.equal(await next, 7)
})
