// A saved scene's model nodes set aside are read at best: each by its rank where that node still
// bears its saved name, else by its name — a file compiled again numbers its nodes otherwise —;
// an entry that does not read is reported and left out, the scene read on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { LoadedModel } from '../world/models/loadedModel.ts'
import { readAside } from './modelAside.ts'

/** A model whose file's nodes bear `names`, by rank — `undefined` a rank a partition's cell places,
 *  which its file's nodes hold none at —: the ranks it set aside, in order. */
function modelOf(...names: (string | undefined)[]) {
  const aside: number[] = []
  const nodes: Object3D[] = []
  names.forEach((name, rank) => {
    if (name !== undefined) nodes[rank] = Object.assign(new Object3D(), { name })
  })
  const model = {
    record: { scene: { nodes } },
    setNodeCollision(rank: number, on: boolean) {
      if (!on) aside.push(rank)
      return model
    },
  }
  return { model: model as unknown as LoadedModel, aside }
}

test('a node set aside is found by its rank where it still bears its name, else by its name', () => {
  const { model, aside } = modelOf('Ground', 'Fence', '', 'Fence')
  readAside(model, [
    { rank: 1, name: 'Fence' },
    { rank: 2, name: '' },
  ])
  assert.deepEqual(aside, [1, 2], 'the ranks as saved')
  const renumbered = modelOf('Fence', 'Ground', 'Gate')
  readAside(renumbered.model, [
    { rank: 1, name: 'Fence' },
    { rank: 0, name: 'Gate' },
  ])
  assert.deepEqual(renumbered.aside, [0, 2], 'each by its name, its rank naming another')
})

test('a node set aside is found by its name past the ranks a partition’s cells place, which its file holds no node at', () => {
  // Ranks 1 and 3 are cells': the file's nodes hold none there.
  const { model, aside } = modelOf('Ground', undefined, 'Gate', undefined, 'Fence')
  const renumbered = [
    { rank: 0, name: 'Fence' },
    { rank: 2, name: 'Tower' },
    { rank: 1, name: '' },
  ]
  assert.doesNotThrow(() => readAside(model, renumbered), 'the read goes on')
  assert.deepEqual(aside, [4, 1], 'by its name past the holes; a cell’s nameless node by its rank')
})

test('an entry that does not read is left out, the others set, the read going on', () => {
  const { model, aside } = modelOf('Ground', 'Fence')
  const wrongs = [3, null, { rank: -1, name: 'Ground' }, { rank: 0.5, name: 'Ground' }]
  const more = [
    { rank: 0 },
    { rank: 0, name: 7 },
    { rank: 0, name: 'Gone' },
    { rank: 5, name: 'Gate' },
  ]
  assert.doesNotThrow(() => readAside(model, [...wrongs, ...more, { rank: 1, name: 'Fence' }]))
  assert.deepEqual(aside, [1], 'the one that reads')
  for (const entries of [undefined, 'Fence', { rank: 1, name: 'Fence' }])
    assert.doesNotThrow(() => readAside(model, entries))
  assert.deepEqual(aside, [1], 'no list, nothing set')
})
