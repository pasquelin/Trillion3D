// Each raw read of a geometry's index of `scripts/lint/lint-corners.ts`, planted in a module and
// linted through the repository's own configuration: refused in the engine's runtime sources;
// passed in the gate, the lossless save, the maths, a test and a fixture. What a runtime file may
// touch of an index and its metadata pass everywhere, and the lint's three lists hold every member
// of an index.
import test from 'node:test'
import assert from 'node:assert/strict'
import { findings } from './lintText.fixture.ts'
import { INDEX_MEMBERS, METADATA_MEMBERS, REFUSED_MEMBERS } from './lint-corners.ts'
import { BufferAttribute } from '../../packages/sdk-core/src/world/buffer/attribute.ts'

/** A module reading `body` of a geometry `g`, an index `index` and a mesh `m`: a declaration the
 *  lint has nothing else to say about. */
const planted = (body: string) =>
  `type A = any\nexport const f = (g: A, index: A, m: A) => {\n  ${body}\n}\n`

/** One planted read per form of a raw read. */
const READS = [
  'return index.array',
  'return index!.array',
  'return g.index.array[0]',
  'return g.index?.array',
  'return g.index!.array',
  'return (g.index as A).array',
  'return m.geometry.index.getX(0)',
  'return g.index!.getComponent(0, 0)',
  'return g.index!.stored(0, 0)',
  'return g.index!.readInto(new Float32Array(3), 0, 1, 0, 3, 1, 0)',
  'return g.getIndex().array',
  'return g.getIndex()?.array',
  'return g.getIndex()!.array',
  'const { array } = g.index!\n  return array',
  'const { count, ...rest } = g.getIndex()\n  return rest',
  'return g.index.clone().array',
  'const { index: { array } } = g\n  return array',
]

/** What a runtime file may touch of an index, and members of what is not a geometry's index. */
const TOUCHES = [
  'return g.index.count',
  'return g.index!.version + index.count',
  'g.index.needsUpdate = true',
  'return g.getIndex()?.clone()',
  'g.index._onChange = () => {}',
  'const { count, version } = g.index!\n  return count + version',
  'return g.index.cell(0).url + m.index.length + m.nodes[index].name',
  'return index.name + g.index.type + g.index!.itemSize',
]

const RUNTIME = [
  'packages/sdk-core/src/planted.ts',
  'packages/sdk-browser/src/session/planted.ts',
  'packages/sdk-core/src/scene/light/shadow/planted.ts',
  'packages/sdk-node/src/planted.mts',
]

test("each raw read of an index is refused in the engine's runtime sources, naming the gate", async () => {
  for (const read of READS)
    for (const path of RUNTIME) {
      const found = await findings(planted(read), path)
      assert.equal(found.length, 1, `${read} in ${path}`)
      assert.match(found[0]!.message, /drawnGroups/, `${read} in ${path}`)
    }
})

test('the gate, the lossless save, the maths, a test and a fixture read an index raw', async () => {
  for (const read of READS)
    for (const path of [
      'packages/sdk-core/src/world/geometry/corners.ts',
      'packages/sdk-browser/src/session/saved/write.ts',
      'packages/math/src/planted.ts',
      'packages/sdk-core/src/planted.test.ts',
      'packages/sdk-browser/src/planted.fixture.ts',
    ])
      assert.deepEqual(await findings(planted(read), path), [], `${read} in ${path}`)
})

test('what a runtime file may touch of an index passes, and what is no index', async () => {
  for (const touch of TOUCHES)
    assert.deepEqual(await findings(planted(touch), RUNTIME[0]!), [], touch)
})

test("the members a runtime file may touch, its metadata and those refused are an index's members, once each", () => {
  const index = new BufferAttribute(new Uint16Array(3), 1)
  const members = new Set(Object.keys(index))
  for (
    let at = Object.getPrototypeOf(index);
    at !== Object.prototype;
    at = Object.getPrototypeOf(at)
  )
    for (const name of Object.getOwnPropertyNames(at)) if (name !== 'constructor') members.add(name)
  const classed = [...INDEX_MEMBERS, ...METADATA_MEMBERS, ...REFUSED_MEMBERS]
  assert.deepEqual(classed.sort(), [...members].sort())
})
