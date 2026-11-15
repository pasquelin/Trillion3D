// `primitiveFinder` (primitiveLookup.ts) replaces an `Array.prototype.find` relaunched
// per mesh — O(n²) on a manifest with n primitives — with two tables built once. It must
// return exactly what `find` returns, including on duplicate keys (the first wins),
// a missing association, and a NaN key (`===` never finds NaN, neither does `find`). The oracle is
// that `find`, applied here because `../geometry/selection/collect.ts` and
// `drive/scene.ts` do not export it separately. A primitive that leaves the array
// (`leaveManifest`) leaves the finder and the object index made over it (`manifestPageIndex.ts`,
// `indexManifestObjects`): `find` over what stays, and an object a number no other holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { leaveManifest, primitiveFinder } from './primitiveLookup.ts'
import { indexManifestObjects } from './manifestPageIndex.ts'
import type { ClusterManifest, Primitive } from '../../../sdk-core/src/contracts/geometry.ts'

const prim = (mesh: number, primitive: number, tag: string) =>
  ({ mesh, primitive, tag }) as unknown as Primitive

/** The reference `find`, as in `../geometry/selection/collect.ts` and `drive/scene.ts`. */
function referenceFind(
  primitives: readonly Primitive[],
  association: { meshes?: number; primitives?: number } | undefined,
) {
  return primitives.find(
    (item) =>
      item.mesh === association?.meshes && item.primitive === (association?.primitives ?? 0),
  )
}

function sameResult(
  primitives: Primitive[],
  association: { meshes?: number; primitives?: number } | undefined,
) {
  const finder = primitiveFinder(primitives)
  assert.equal(finder(association), referenceFind(primitives, association))
}

test('an empty manifest never finds anything', () => {
  sameResult([], { meshes: 0, primitives: 0 })
  sameResult([], undefined)
})

test('undefined association looks up the pair (undefined, 0), which nothing ever carries', () => {
  const primitives = [prim(0, 0, 'a'), prim(1, 0, 'b')]
  sameResult(primitives, undefined)
})

test('primitives default to 0 when the association does not specify them', () => {
  const primitives = [prim(2, 0, 'a')]
  sameResult(primitives, { meshes: 2 })
})

test('a duplicate key (same mesh, same primitive): the first declared wins', () => {
  const premiere = prim(3, 1, 'premiere')
  const primitives = [premiere, prim(3, 1, 'seconde'), prim(3, 1, 'troisieme')]
  const finder = primitiveFinder(primitives)
  assert.equal(finder({ meshes: 3, primitives: 1 }), premiere)
  assert.equal(
    finder({ meshes: 3, primitives: 1 }),
    referenceFind(primitives, { meshes: 3, primitives: 1 }),
  )
})

test('a NaN mesh or NaN primitive in the manifest is never findable, as with ===', () => {
  const primitives = [prim(NaN, 0, 'meshNaN'), prim(4, NaN, 'primNaN'), prim(4, 0, 'valide')]
  sameResult(primitives, { meshes: NaN, primitives: 0 })
  sameResult(primitives, { meshes: 4, primitives: NaN })
  sameResult(primitives, { meshes: 4, primitives: 0 })
})

test('an association that asks for NaN never finds anything, even if an item carries NaN', () => {
  const primitives = [prim(NaN, 0, 'meshNaN')]
  sameResult(primitives, { meshes: NaN, primitives: 0 })
})

test('several meshes and several primitives per mesh: each pair finds exactly its item', () => {
  const primitives: Primitive[] = []
  for (let mesh = 0; mesh < 5; mesh++)
    for (let p = 0; p < 4; p++) primitives.push(prim(mesh, p, `${mesh}/${p}`))
  const finder = primitiveFinder(primitives)
  for (let mesh = 0; mesh < 5; mesh++)
    for (let p = 0; p < 4; p++) {
      const association = { meshes: mesh, primitives: p }
      assert.equal(finder(association), referenceFind(primitives, association), `${mesh}/${p}`)
    }
  sameResult(primitives, { meshes: 5, primitives: 0 }) // mesh outside catalogue
  sameResult(primitives, { meshes: 0, primitives: 99 }) // primitive outside catalogue
})

test('one finder per primitives array: every caller shares it, a primitive pushed since is found', () => {
  const primitives = [prim(6, 0, 'first')]
  const finder = primitiveFinder(primitives)
  assert.equal(primitiveFinder(primitives), finder, 'built once')
  const later = prim(7, 0, 'later')
  primitives.push(later)
  assert.equal(finder({ meshes: 7 }), later)
})

test('a primitive that leaves the array is found no more: the next of its key in its stead, and those pushed after', () => {
  const premiere = prim(3, 1, 'premiere'),
    other = prim(4, 0, 'other')
  const primitives = [premiere, other, prim(3, 1, 'seconde')]
  const finder = primitiveFinder(primitives)
  assert.equal(finder({ meshes: 3, primitives: 1 }), premiere)
  assert.ok(leaveManifest(primitives, premiere))
  assert.equal(primitives.length, 2)
  sameResult(primitives, { meshes: 3, primitives: 1 })
  assert.ok(leaveManifest(primitives, other))
  sameResult(primitives, { meshes: 4 })
  const later = prim(5, 0, 'later')
  primitives.push(later)
  assert.equal(finder({ meshes: 5 }), later, 'one pushed after a leave, found')
  assert.equal(
    leaveManifest(primitives, other),
    false,
    'one the array does not hold leaves nothing',
  )
})

test('a primitive that leaves the manifest belongs to no object any more; one joined after takes a number of its own', () => {
  const paged = (mesh: number, url: string) =>
    ({ mesh, primitive: 0, pages: [{ url }] }) as unknown as Primitive
  const first = paged(0, 'a'),
    second = paged(1, 'b')
  const metadata = { primitives: [first, second] } as unknown as ClusterManifest
  const objectOf = indexManifestObjects(metadata)
  assert.deepEqual([objectOf('a'), objectOf('b')], [0, 1], 'each its place in the manifest')
  leaveManifest(metadata.primitives, first)
  assert.equal(objectOf('a'), undefined, 'its pages belong to none')
  assert.equal(objectOf('b'), 1, 'the other keeps its number')
  metadata.primitives.push(paged(2, 'c'))
  assert.equal(objectOf('c'), 2, 'one joined after, a number no other holds')
})
