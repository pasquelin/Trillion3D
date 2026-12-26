// The cells that hold their actor are told to who seats it (`../../frame/prepare/worldSeats.ts`): each
// once as its first hold comes, whatever the holds after it, and once as its last leaves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { opened, served } from './worldRoots.fixture.ts'

test('a cell is told once as its first hold comes, and once as its last leaves', async (t) => {
  const { manifest } = served(t)
  const { roots } = await opened(t, manifest)
  const told: [number, boolean][] = []
  const stop = roots.watchCells((cell, held) => void told.push([cell, held]))
  await roots.hold(1)
  await roots.hold(1)
  await roots.hold(0)
  assert.deepEqual([...roots.cells()].sort(), [0, 1])
  roots.release(1)
  assert.deepEqual(
    told,
    [
      [1, true],
      [0, true],
    ],
    'held still',
  )
  roots.release(1)
  roots.release(1)
  assert.deepEqual(told.slice(2), [[1, false]])
  assert.deepEqual([...roots.cells()], [0])
  stop()
  roots.release(0)
  assert.equal(told.length, 3)
})
