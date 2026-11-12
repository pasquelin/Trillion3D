// The values written to a graph's parameters — a write of its own, a parameter collection's — reach
// the world's entry in place: no key built, no mesh read again (`materials.ts`, `writeValues`); and
// a world keeps an instance as an instance over one copy of its parent (`heldMaterialCopy`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { GraphStore } from '../../../../../sdk-core/src/world/material/graph/graph.ts'
import { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import { GraphInstance } from '../../../../../sdk-core/src/world/material/graph/instance.ts'
import { collectionSlot } from '../../../../../sdk-core/src/world/material/graph/collections.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import '../../../wasm/sdkWasm.fixture.ts'
import { createWorldNotices } from '../../../diagnostic/world/worldNotices.ts'
import { createWorldContents } from '../contents.ts'
import { createWorldLink } from '../link.ts'
import { createWorldMaterials } from './materials.ts'
import { Scene } from '../scene.ts'
import { runtimeOf, sessionStandIn, type Open } from '../runtime.fixture.ts'

/** A surface whose base colour is its tint times the collection `wind`'s strength. */
function windMaterial(wind: ReturnType<typeof material.parameterCollection>, red = 1) {
  const g = material.graph('surface')
  const tint = g.vectorParameter('tint', [red, 1, 1, 1])
  g.output('baseColor', g.multiply(tint, g.collectionParameter(wind, 'strength')))
  return material.meshStandard({ graph: g })
}

/** A world whose meshes wear `worn`, resolved and seated, its link told; the frames it asks. */
async function world(...worn: (Material | Material[])[]) {
  const scene = object.group()
  const contents = createWorldContents(scene, createWorldNotices())
  const lights = { boundsMoved() {}, held: null, holds: () => false }
  const asked = { frames: 0 }
  const link = createWorldLink({
    ...{ contents, lights: lights as never, relight() {}, repicture() {}, schedule() {}, sky() {} },
    notices: { say() {} },
    invalidate: () => void asked.frames++,
  })
  const meshes = worn.map((m) => object.mesh(geometry.box(1, 1, 1), m))
  for (const mesh of meshes) scene.add(mesh)
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  contents.repainted()
  for (const mesh of meshes) mesh._link = link
  const entryOf = (at: number) => contents.seats.get(meshes[at])!.batch.entry
  return { contents, meshes, asked, entryOf }
}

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

test('an instance written by its own values, or through its parent, is written in place', async () => {
  const g = material.graph('surface')
  g.output('baseColor', g.vectorParameter('tint', [1, 1, 1, 1]))
  const parent = material.meshStandard({ graph: g })
  const instance = material.instance(parent, { tint: [1, 0, 0, 1] })
  const { contents, entryOf } = await world(instance)
  const entry = entryOf(0)
  instance.graph!.set('tint', [0, 0, 1, 1])
  parent.graph!.set('other', 2)
  assert.equal(contents.staleCount, 0)
  assert.deepEqual(entry.material.graph!.values.get('tint'), [0, 0, 1, 1])
  assert.equal(entry.material.graph!.values.get('other'), 2)
  parent.graph!.output('roughness', parent.graph!.constant(0.5))
  assert.equal(contents.staleCount, 1, 'a node written is another program: read again')
})

test('a value an instance drops is dropped from its entry in place: it reads its parent’s again', async () => {
  const g = material.graph('surface')
  g.output('baseColor', g.vectorParameter('tint', [1, 1, 1, 1]))
  g.output('roughness', g.scalarParameter('wear', 0.2))
  g.set('tint', [0, 1, 0, 1])
  const parent = material.meshStandard({ graph: g })
  const red = material.instance(parent, { tint: [1, 0, 0, 1] })
  const { contents, entryOf } = await world(red)
  const entry = entryOf(0),
    graph = red.graph as GraphInstance
  graph.set('wear', 0.8)
  assert.equal(entry.material.graph!.values.get('wear'), 0.8)
  graph.unset('wear')
  graph.unset('tint')
  assert.equal(contents.staleCount, 0, 'no mesh read again')
  assert.equal(entry.material.graph!.values.has('wear'), false, 'the node’s own value again')
  assert.deepEqual(entry.material.graph!.values.get('tint'), [0, 1, 0, 1], 'its parent’s')
})

test('a thousand instances are kept over one copy of their parent: no node added again, nothing signed again', () => {
  const g = material.graph('surface')
  let pin = g.vectorParameter('tint', [1, 1, 1, 1])
  for (let at = 0; at < 20; at++) pin = g.add(pin, g.constant(at / 100))
  g.output('baseColor', pin)
  const parent = material.meshStandard({ graph: g })
  const instances = Array.from({ length: 1000 }, (_, at) =>
    material.instance(parent, { tint: [at / 1000, 0, 0, 1] }),
  )
  const table = createWorldMaterials()
  let added = 0
  const addNode = GraphStore.prototype.addNode
  GraphStore.prototype.addNode = function (this: GraphStore, ...args: Parameters<typeof addNode>) {
    added++
    return addNode.apply(this, args)
  }
  let entries
  try {
    entries = instances.map((instance) => table.entryOf(instance))
  } finally {
    GraphStore.prototype.addNode = addNode
  }
  assert.equal(new Set(entries).size, 1000, 'an entry each')
  assert.equal(added, g.nodes.length, 'one copy of the parent, shared')
  const held = entries.map((entry) => entry.material.graph as GraphInstance)
  assert.ok(
    held.every((graph) => graph instanceof GraphInstance && graph.parent === held[0].parent),
  )
  assert.notEqual(held[0].parent, g, 'a copy: a node written to the parent is not the entry’s')
  const stringify = JSON.stringify
  let signed = 0
  JSON.stringify = ((...args: unknown[]) => (
    signed++,
    Reflect.apply(stringify, JSON, args)
  )) as typeof stringify
  try {
    assert.equal(held[999].signature(), g.signature(), 'the parent’s program, its text carried')
  } finally {
    JSON.stringify = stringify
  }
  assert.equal(signed, 0, 'nothing signed again')
  assert.deepEqual(held[999].values.get('tint'), [0.999, 0, 0, 1], 'its own values')
  g.set('tint', [0, 1, 0, 1])
  const next = table.entryOf(material.instance(parent, { other: 1 }))
  assert.notEqual(
    (next.material.graph as GraphInstance).parent,
    held[0].parent,
    'the parent written since: a copy of it as it is now',
  )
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
