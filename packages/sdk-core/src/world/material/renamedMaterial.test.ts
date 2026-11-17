// A material saved or made under the names the engine had before it renamed them — its kind, a
// field, a field's value, its graph's domain and the image a scene texture node reads — is its twin
// made under the new names (`RENAMED`, `RENAMED_VALUES`): made, written by a page, its graph read
// back from a saved world.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RENAMED, RENAMED_VALUES } from '../../contracts/renamedNames.ts'
import { oldNames } from '../../contracts/renamedNames.fixture.ts'
import { fieldKind } from '../fields/fieldCheck.ts'
import { MaterialGraph } from './graph/api.ts'
import type { GraphData } from './graph/graph.ts'
import { material } from './index.ts'
import { Material, heldParameters } from './material.ts'
import type { MaterialParameters } from './materialParameters.ts'

/** The old name of `name` in `table`, `name` itself where it kept it. */
const oldOf = (table: Readonly<Record<string, string>>, name: string) =>
  oldNames(table).get(name) ?? name

/** The fields of a material that are no object, by name: what two materials made alike share. */
const plain = (made: Material) =>
  Object.fromEntries([...heldParameters(made)].filter(([, value]) => typeof value !== 'object'))

/** Each renamed value of a material's field as `[old field, field, old value, value]`. */
const ROWS = Object.entries(RENAMED_VALUES).flatMap(([field, values]) =>
  fieldKind('Material', field) === undefined
    ? []
    : Object.entries(values).map(([was, value]) => [oldOf(RENAMED.key, field), field, was, value]),
)

test('a material made with a field and its value under their old names is its twin made under the new ones', (t) => {
  t.mock.method(console, 'warn', () => {})
  assert.ok(ROWS.length >= 5, `${ROWS.length} renamed values of a material's fields`)
  for (const [old, field, was, value] of ROWS) {
    const twin = new Material('meshStandard', { [field!]: value } as MaterialParameters)
    const made = new Material('meshStandard', { [old!]: was } as MaterialParameters)
    assert.equal(made[field!], value, `${old}: ${was} read as ${field}: ${value}`)
    assert.equal(Object.hasOwn(made, old!) && old !== field, false, `${old} not held`)
    assert.deepEqual(plain(made), plain(twin), `${old}: ${was}, as its twin`)
  }
})

test('a material written by a page under an old field and value holds the new ones', (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const [old, field, was, value] of ROWS) {
    const twin = new Material('meshStandard')
    twin[field!] = value
    const made = new Material('meshStandard')
    made[old!] = was
    assert.equal(made[field!], value, `${old} = ${was}`)
    assert.deepEqual(plain(made), plain(twin), `${old} = ${was}, as its twin`)
  }
})

test('a field read under its old name is its new one, never a field of the material’s own', (t) => {
  t.mock.method(console, 'warn', () => {})
  let read = 0
  for (const [old, field] of Object.entries(RENAMED.key)) {
    if (fieldKind('Material', field) === undefined) continue
    const made = new Material('meshStandard')
    assert.equal(made[old], made[field], `${old} read as ${field}`)
    for (const [was, value] of Object.entries(RENAMED_VALUES[field] ?? {})) {
      made[old] = was
      assert.equal(made[old], value, `${old} = ${was} read back as ${value}`)
    }
    assert.equal(Object.hasOwn(made, old), false, `${old} not held`)
    read++
  }
  assert.ok(read >= 1, `${read} renamed fields of a material read`)
})

test('a field and its value written again the same under their old names tell no wearer a change', (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const [old, , was] of ROWS) {
    const made = new Material('meshStandard')
    const told = t.mock.fn()
    made._listeners.subscribe(told)
    made[old!] = was
    const once = told.mock.callCount()
    assert.ok(once <= 1, `${old} = ${was}: one change at most`)
    made[old!] = was
    assert.equal(told.mock.callCount(), once, `${old} = ${was} again: no change`)
  }
})

test('a material of a domain under its old name is of the new one, as its twin', (t) => {
  t.mock.method(console, 'warn', () => {})
  const old = oldOf(RENAMED.materialDomain, 'lightPattern')
  assert.notEqual(old, 'lightPattern')
  const made = new Material(old)
  const twin = material.lightPattern()
  assert.equal(made.kind, twin.kind)
  assert.equal(made.domain, 'lightPattern')
  assert.equal(new MaterialGraph(old as never).domain, 'lightPattern')
})

test('a saved graph of a domain under its old name reads back as its twin', (t) => {
  t.mock.method(console, 'warn', () => {})
  const twin = material.graph('lightPattern')
  twin.output('emissive', twin.constant(1, 0.8, 0.5))
  const saved = twin.toJSON()
  const old = { ...saved, domain: oldOf(RENAMED.materialDomain, 'lightPattern') } as GraphData
  assert.deepEqual(MaterialGraph.fromJSON(old).toJSON(), saved)
})

test('a scene texture read under its old name, saved or called, is its twin', (t) => {
  t.mock.method(console, 'warn', () => {})
  const old = oldOf(RENAMED.sceneTexture, 'markedDepth')
  const twin = material.graph('postProcess')
  twin.output('emissive', twin.channel(twin.sceneTexture('markedDepth'), 'rgb'))
  const saved = twin.toJSON()
  const byOld: GraphData = {
    ...saved,
    nodes: saved.nodes.map((node) =>
      node.kind === 'sceneTexture' ? { ...node, props: { ...node.props, id: old } } : node,
    ),
  }
  assert.notDeepEqual(byOld, saved)
  assert.deepEqual(MaterialGraph.fromJSON(byOld).toJSON(), saved, 'saved')
  const called = material.graph('postProcess')
  called.output('emissive', called.channel(called.sceneTexture(old as never), 'rgb'))
  assert.deepEqual(called.toJSON(), saved, 'called')
})
