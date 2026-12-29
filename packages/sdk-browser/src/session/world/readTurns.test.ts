// The turns of a world's fresh reads (`cutContent.ts`, `createReadTurns`): the long ones first,
// each kind in the order asked, one that throws failing alone. A scene of hundreds of small meshes
// read its few long ones last: their cuts, the longest, started once every small one was read, and
// its first image waited for them (#1606).
import test from 'node:test'
import assert from 'node:assert/strict'
import { LOAD_PRIORITY } from '../../../../sdk-core/src/contracts/loadPriority.ts'
import { createReadTurns } from './cutContent.ts'

test('a long read asked after short ones passes before those still waiting', async () => {
  const turns = createReadTurns(),
    order: string[] = []
  const read = (name: string, corners?: number) => turns.read(() => order.push(name), { corners })
  await Promise.all([read('a', 300), read('b'), read('c', 90_000), read('d', 48_000)])
  assert.deepEqual(order, ['c', 'd', 'a', 'b'])
})

// A hundred background meshes marked to load last were read before the one the first image waits
// for, a small one.
test('a read passes by its load priority before its length', async () => {
  const turns = createReadTurns(),
    order: string[] = []
  const read = (name: string, priority: number, corners: number) =>
    turns.read(() => order.push(name), { priority, corners })
  await Promise.all([
    read('background', LOAD_PRIORITY.deferred, 600_000),
    read('scene', LOAD_PRIORITY.normal, 300),
    read('player', LOAD_PRIORITY.critical, 1500),
  ])
  assert.deepEqual(order, ['player', 'scene', 'background'])
})

// The player's mesh shares its geometry with a background one that asked first: it waited for every
// other read of the scene.
test('a read a sooner mesh shares passes at its priority, once', async () => {
  const turns = createReadTurns(),
    order: string[] = []
  const shared = { priority: LOAD_PRIORITY.deferred, corners: 300 }
  const reads = [
    turns.read(() => order.push('shared'), shared),
    turns.read(() => order.push('scene'), { priority: LOAD_PRIORITY.normal }),
  ]
  turns.sooner(shared, LOAD_PRIORITY.critical)
  turns.sooner(shared, LOAD_PRIORITY.low)
  await Promise.all(reads)
  await turns.read(() => order.push('next'))
  assert.deepEqual(order, ['shared', 'scene', 'next'])
})

test('a read that throws fails alone, and the next ones pass', async () => {
  const turns = createReadTurns()
  const refused = turns.read<number>(() => {
    throw new Error('no triangles')
  })
  const next = turns.read(async () => 7)
  await assert.rejects(refused, /no triangles/)
  assert.equal(await next, 7)
})
