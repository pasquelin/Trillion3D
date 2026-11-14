// Parameter collections (`collections.ts`): named values every graph that reads them takes, a write
// of one reaching each as a parameter value — no program changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../index.ts'
import { MaterialGraph } from './api.ts'
import { collectionReaders, collectionSlot } from './collections.ts'
import { collectUntil } from '../../../runtime/collect.fixture.ts'

/** A collection named `name` for one test: freed at its end. */
function made(name: string, values: Record<string, number | number[]>) {
  const collection = material.parameterCollection(name, values)
  test.after(() => collection.dispose())
  return collection
}

test('a graph reading a collection takes its value now and at each write, as a parameter value: no program changes', () => {
  const wind = made('Wind', { strength: 0.5, direction: [1, 0, 0, 0] })
  const g = material.graph('surface')
  const strength = g.collectionParameter(wind, 'strength')
  g.output('emissive', g.multiply(strength, g.collectionParameter(wind, 'direction')))
  assert.deepEqual(g.nodes[0].props, { collection: 'Wind', name: 'strength', value: [0.5] })
  assert.deepEqual(g.nodes[1].props.value, [1, 0, 0, 0])
  assert.equal(g.values.get(collectionSlot('Wind', 'strength')), 0.5)
  const { shape } = g
  let heard = 0
  g._listeners.subscribe(() => heard++)
  wind.set('strength', 0.8)
  wind.set('direction', [0, 0, 1, 0])
  assert.equal(g.values.get('@Wind/strength'), 0.8)
  assert.deepEqual(g.values.get('@Wind/direction'), [0, 0, 1, 0])
  assert.equal(heard, 2, 'each write is heard by the material wearing it')
  assert.equal(g.shape, shape, 'the same program')
  assert.equal(wind.get('strength'), 0.8)
  assert.deepEqual(wind.names(), ['strength', 'direction'])
})

test('a collection refuses a parameter it lacks, a change of kind, a value of no numbers and a second of its name', () => {
  const sun = made('Sun', { height: 1 })
  assert.throws(() => sun.set('angle', 1), /collection 'Sun' has no parameter 'angle'/)
  assert.throws(() => sun.set('height', [1, 2]), /keeps its kind/)
  assert.throws(() => sun.set('height', Number.NaN), /a number or two to four numbers/)
  assert.throws(() => material.parameterCollection('Sun'), /named 'Sun' exists/)
  assert.throws(
    () => material.graph('surface').collectionParameter(sun, 'angle'),
    /no parameter 'angle'/,
  )
  sun.dispose()
  const again = made('Sun', { height: 2 })
  assert.equal(again.get('height'), 2, 'a disposed collection frees its name')
})

test('a graph made before its collection reads it once made; a saved graph read back follows it, a copy holds its values', () => {
  const first = made('Early', { level: 1 })
  const g = material.graph('surface')
  g.output('emissive', g.collectionParameter(first, 'level'))
  first.dispose()
  const read = MaterialGraph.fromJSON(JSON.parse(JSON.stringify(g.toJSON())))
  const copy = g.clone()
  const late = made('Early', { level: 3 })
  assert.equal(read.values.get('@Early/level'), 3, 'the graph read back follows the name')
  assert.equal(g.values.get('@Early/level'), 3)
  assert.equal(copy.values.get('@Early/level'), 1, 'a copy holds the values it was copied with')
  late.set('level', 4)
  assert.equal(copy.values.get('@Early/level'), 1)
  assert.equal(read.values.get('@Early/level'), 4)
})

test('a collection read in a function is the calling graph’s to take, not the function’s', () => {
  const tint = made('Tint', { warmth: 0.25 })
  const fn = material.function('Warm')
  fn.output('w', fn.collectionParameter(tint, 'warmth'))
  const g = material.graph('surface')
  g.output('emissive', g.call(fn).w)
  assert.equal(g.values.get('@Tint/warmth'), 0.25)
  tint.set('warmth', 0.75)
  assert.equal(g.values.get('@Tint/warmth'), 0.75, 'the caller takes the write')
  assert.equal(fn.values.size, 0, 'the function takes none: a write of it would be a new program')
})

test('a saved graph read back takes its collections’ live values, not the ones it was saved with', () => {
  const wind = made('Gale', { strength: 0.5 })
  const fn = material.function('Sway')
  fn.output('s', fn.collectionParameter(wind, 'strength'))
  // Read directly, and through a function, whose collections the graph follows as it is read.
  const direct = material.graph('surface'),
    called = material.graph('surface')
  direct.output('emissive', direct.collectionParameter(wind, 'strength'))
  called.output('emissive', called.call(fn).s)
  const saved = [direct, called].map((g) => JSON.stringify(g.toJSON()))
  wind.set('strength', 0.9)
  for (const [at, json] of saved.entries()) {
    assert.match(json, /"@Gale\/strength":0.5/, 'saved with 0.5')
    const read = MaterialGraph.fromJSON(JSON.parse(json))
    assert.equal(read.values.get('@Gale/strength'), 0.9, `graph ${at}: the live value`)
  }
})

test('a graph let go takes its reader out of the collection it reads, written since or not', async () => {
  const still = made('Still', { level: 1 })
  ;(() => {
    for (let k = 0; k < 20; k++) {
      const g = material.graph('surface')
      g.output('emissive', g.collectionParameter(still, 'level'))
    }
  })()
  assert.equal(collectionReaders('Still'), 20)
  assert.ok(
    await collectUntil(() => collectionReaders('Still') === 0),
    'each reader gone with its graph, the collection never written again',
  )
})
