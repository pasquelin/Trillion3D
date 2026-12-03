// The values written to a graph's parameters — a write of its own, a parameter collection's — reach
// the world's entry in place: no key built, no mesh read again (`materials.ts`, `writeValues`).
// What a world does with an instance's values is in `graphInstances.test.ts`.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import { collectionSlot } from '../../../../../sdk-core/src/world/material/graph/collections.ts'
import '../../../wasm/sdkWasm.fixture.ts'
import { createWorldMaterials } from './materials.ts'
import { windMaterial, world } from './graphWorld.fixture.ts'
import { Scene } from '../scene.ts'
import { runtimeOf, sessionStandIn, type Open } from '../runtime.fixture.ts'

test('a collection written reaches each entry in place: no mesh read again, one repaint each', async (t) => {
  const wind = material.parameterCollection('Gust', { strength: 0.5 })
  t.after(() => wind.dispose())
  const own = windMaterial(wind),
    parent = windMaterial(wind, 0.5)
  const instance = material.instance(parent, { tint: [0, 1, 0, 1] })
  const { contents, asked, entryOf } = await world(own, instance)
  const entries = [entryOf(0), entryOf(1)]
  const keys = entries.map((entry) => entry.key)
  wind.set('strength', 0.75)
  assert.equal(contents.staleCount, 0, 'no mesh read again')
  assert.equal(asked.frames, 2, 'a frame asked by each')
  assert.ok(contents.repaintPending)
  assert.deepEqual(
    contents.repainted().map(({ entry, values }) => [entry, values]),
    entries.map((entry) => [entry, true]),
  )
  const slot = collectionSlot('Gust', 'strength')
  for (const entry of entries) assert.equal(entry.material.graph!.values.get(slot), 0.75)
  assert.deepEqual(
    entries[1].material.graph!.values.get('tint'),
    [0, 1, 0, 1],
    'the instance’s own',
  )
  // Read again for another field, a material keys its entry anew, which it keeps.
  own.roughness = 0.25
  await contents.resolve()
  contents.seat()
  assert.equal(entryOf(0), entries[0])
  assert.notEqual(entries[0].key, keys[0])
  assert.equal(entries[0].material.roughness, 0.25)
})

test('an entry written in place lets go of the key of the values it held', () => {
  const table = createWorldMaterials()
  const g = material.graph('surface')
  g.output('baseColor', g.vectorParameter('tint', [1, 1, 1, 1]))
  g.set('tint', [1, 1, 1, 1])
  const lamp = material.meshStandard({ graph: g })
  // A material of the same values, read once the lamp's are written.
  const old = material.meshStandard({ graph: g.clone() })
  const entry = table.entryOf(lamp)
  assert.equal(table.writeValues(lamp), true, 'nothing moved: nothing to write')
  assert.deepEqual(table.takeRepainted(), [])
  g.set('tint', [1, 0, 0, 1])
  assert.equal(table.writeValues(lamp), true)
  assert.equal(table.writeValues(lamp), true, 'told again by another wearer: written once')
  assert.deepEqual(table.takeRepainted(), [{ entry, values: true }])
  assert.deepEqual(entry.material.graph!.values.get('tint'), [1, 0, 0, 1])
  assert.notEqual(table.entryOf(old), entry, 'the values it held are no longer its key')
  assert.equal(table.entryOf(lamp), entry, 'read again: its own')
  g.set('tint', [0, 1, 0, 1])
  lamp.roughness = 0.5
  assert.equal(table.writeValues(lamp), false, 'another write pending: read again')
})

test('a vector written with the numbers the entry holds is no write; one written in place in its own array is', () => {
  const table = createWorldMaterials()
  const g = material.graph('surface')
  g.output('baseColor', g.vectorParameter('tint', [1, 1, 1, 1]))
  const lamp = material.meshStandard({ graph: g })
  const entry = table.entryOf(lamp)
  g.set('tint', [1, 0, 0, 1])
  table.writeValues(lamp)
  assert.deepEqual(table.takeRepainted(), [{ entry, values: true }], 'other numbers: written')
  g.set('tint', [1, 0, 0, 1])
  assert.equal(table.writeValues(lamp), true)
  assert.deepEqual(table.takeRepainted(), [], 'a new array of the same numbers: nothing written')
  const tint = [0, 1, 0, 1]
  g.set('tint', tint)
  table.writeValues(lamp)
  table.takeRepainted()
  tint[0] = 1
  g.set('tint', tint)
  table.writeValues(lamp)
  assert.deepEqual(
    table.takeRepainted(),
    [{ entry, values: true }],
    'its own array written in place: written',
  )
  assert.deepEqual(entry.material.graph!.values.get('tint'), [1, 1, 0, 1])
  g.set('tint', tint)
  table.writeValues(lamp)
  assert.deepEqual(
    table.takeRepainted(),
    [],
    'its own array again, unchanged: the entry keeps a copy',
  )
})

test('an entry owns its vectors from its making: numbers held repaint nothing, none made per write', () => {
  const table = createWorldMaterials()
  const g = material.graph('surface')
  const tint = g.vectorParameter('tint', [1, 1, 1, 1])
  g.output('baseColor', g.multiply(tint, g.vectorParameter('glow', [0, 0, 0, 1])))
  g.set('tint', [1, 0, 0, 1])
  g.set('glow', [0, 1, 0, 1])
  const lamp = material.meshStandard({ graph: g })
  const entry = table.entryOf(lamp)
  g.set('tint', [1, 0, 0, 1])
  table.writeValues(lamp)
  assert.deepEqual(table.takeRepainted(), [], 'the numbers held: nothing')
  const owned = entry.material.graph!.values.get('tint')
  for (let frame = 1; frame <= 3; frame++) {
    g.set('tint', [frame, 0, 0, 1])
    table.writeValues(lamp)
  }
  assert.equal(entry.material.graph!.values.get('tint'), owned, 'written into its own array')
  assert.deepEqual(owned, [3, 0, 0, 1])
  assert.deepEqual(table.takeRepainted(), [{ entry, values: true }])
})

test('values the table cannot take in place are read again as any write', async (t) => {
  const wind = material.parameterCollection('Breeze', { strength: 0.5 })
  t.after(() => wind.dispose())
  const twin = windMaterial(wind, 0.25)
  const shared = [twin, twin.clone()]
  const layered = windMaterial(wind, 0.75)
  const pending = windMaterial(wind, 0.5)
  const { contents, entryOf } = await world(...shared, [layered, layered], pending)
  assert.equal(entryOf(0), entryOf(1), 'one entry for both')
  pending.roughness = 0.5
  wind.set('strength', 0.75)
  // The twin's copy holds the value it was copied with; the twin alone moves.
  assert.equal(
    contents.staleCount,
    3,
    'an entry two materials share, a mesh of several, a write pending',
  )
  await contents.resolve()
  contents.seat()
  assert.notEqual(entryOf(0), entryOf(1), 'copied on write')
})

test('a saved graph of three numbers on a parameter of four, and another of the same program, are written in place as they were saved', () => {
  const saved = (tint: number[]) =>
    MaterialGraph.fromJSON({
      domain: 'surface',
      nodes: [
        {
          id: 0,
          kind: 'vectorParameter',
          props: { name: 'tint', value: [1, 0.9, 0.7, 1] },
          inputs: {},
        },
      ],
      outputs: { baseColor: { node: 0, output: 0 } },
      values: { tint },
    })
  const table = createWorldMaterials()
  const lamp = material.meshStandard({ graph: saved([1, 0.5, 0.2]) })
  const entry = table.entryOf(lamp)
  lamp.graph = saved([0.2, 0.5, 1])
  assert.equal(table.entryOf(lamp), entry, 'read again in place, never refused')
  assert.deepEqual(
    entry.material.graph!.values.get('tint'),
    [0.2, 0.5, 1],
    'the copy holds its numbers',
  )
  assert.deepEqual(table.takeRepainted(), [{ entry, values: true }])
})

test('a collection written each frame refreshes the open session with its values: never a seat nor a reopen', async (t) => {
  const wind = material.parameterCollection('Storm', { strength: 0.5 })
  t.after(() => wind.dispose())
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const { session } = sessionStandIn()
  let opened = 0
  const refreshed: (boolean | undefined)[] = []
  Object.assign(session, {
    refreshMaterials: (values?: boolean) => (refreshed.push(values), true),
  })
  const open = (async () => (opened++, session)) as unknown as Open
  const runtime = runtimeOf(scene, Promise.resolve(), (error) => assert.fail(String(error)), open)
  scene.add(object.mesh(geometry.box(1, 1, 1), windMaterial(wind)))
  await runtime.settled()
  runtime.render()
  refreshed.length = 0
  for (let frame = 0; frame < 60; frame++) {
    wind.set('strength', frame / 60)
    runtime.render()
  }
  runtime.dispose()
  assert.equal(opened, 1, 'one session')
  assert.equal(refreshed.length, 60, 'refreshed at each new value')
  assert.ok(
    refreshed.every((values) => values === true),
    'its values written',
  )
})
