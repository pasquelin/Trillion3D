import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { createWorldCuts } from './cuts.ts'
import { countingLink } from '../../../../sdk-core/src/world/object/sceneLink.fixture.ts'
import '../../wasm/sdkWasm.fixture.ts'

// A cut encodes its pages in the SDK module (`runtimeCut.ts`), which the fixture instantiates from
// the bytes the repository ships.

// A line worn by a dashed material is read with its distance along the line; the same line
// worn solid is read without it, into a resource of its own.
test('a dashed line is read with its distance along the line, a solid one without', async () => {
  const cuts = createWorldCuts()
  const path = geometry.createBuffer({
    position: new BufferAttribute(new Float32Array([0, 0, 0, 4, 0, 0]), 3),
  })
  const dashed = await cuts.of(object.line(path, material.lineDashed({ dashSize: 0.3 })))
  const solid = await cuts.of(object.line(path, material.line()))
  assert.deepEqual(Array.from(dashed!.drawn.uvs!), [0, 0, 0, 0, 4, 0, 4, 0])
  assert.equal(solid!.drawn.uvs, null)
  assert.notEqual(dashed!.key, solid!.key)
  cuts.dispose()
})

// A blended surface draws from its pages what it drew from its floats, in the paint order of its
// source: an opaque wearer of the same geometry is cut in a resource of its own.
test('a blended wearer is cut apart from an opaque one of the same geometry', async () => {
  const cuts = createWorldCuts()
  const sphere = geometry.sphere(1, 16, 12)
  const opaque = await cuts.of(object.mesh(sphere, material.meshStandard()))
  const blended = await cuts.of(
    object.mesh(sphere, material.meshStandard({ transparent: true, opacity: 0.5 })),
  )
  assert.notEqual(opaque!.key, blended!.key)
  cuts.dispose()
})

// A static surface draws at once from pages of one level, then from the same triangles with their
// coarser levels: the refined resource takes the content and its wearers are told, so the world
// seats them on it; the first, worn by no one any more, is let go. Its rays keep the first's tree.
test('a static mesh draws first on one level, then on its coarser levels, its wearers read again', async () => {
  const cuts = createWorldCuts()
  const { link, heard } = countingLink()
  const reread: unknown[] = []
  cuts.reread = (each) => reread.push(each)
  const mesh = object.mesh(geometry.sphere(1, 32, 16), material.meshStandard())
  mesh._link = link
  const first = (await cuts.of(mesh))!
  assert.equal(first.runtime.primitive.structure!.groups.length, 0)
  await cuts.refined()
  assert.deepEqual(reread, [mesh], 'the contents read it again')
  assert.deepEqual(heard, [], 'its scene link — its physics — hears no change: no triangle changed')
  const refined = (await cuts.of(mesh))!
  assert.notEqual(refined, first)
  // Filed under the same content, its pages under a key of their own: seated apart from the first.
  assert.equal(refined.content, first.key)
  assert.notEqual(refined.key, first.key)
  assert.equal(refined.runtime.primitive.rayTracing, first.runtime.primitive.rayTracing)
  assert.ok(refined.runtime.primitive.structure!.groups.length > 0)
  assert.ok(refined.users.has(mesh) && !first.users.size)
  assert.equal(cuts.counts.cuts, 1)
  cuts.dispose()
})

// A blended surface keeps its paint order, which a level would reorder: it is cut once.
test('a blended mesh is cut once, on one level', async () => {
  const cuts = createWorldCuts()
  const { link, heard } = countingLink()
  const mesh = object.mesh(
    geometry.sphere(1, 32, 16),
    material.meshStandard({ transparent: true, opacity: 0.5 }),
  )
  mesh._link = link
  const first = await cuts.of(mesh)
  await cuts.refined()
  assert.deepEqual(heard, [])
  assert.equal(await cuts.of(mesh), first)
  cuts.dispose()
})

test('a resource no mesh draws by its refinement’s turn, a session holding it, is refined once worn again', async () => {
  const cuts = createWorldCuts()
  const reread: unknown[] = []
  cuts.reread = (each) => reread.push(each)
  const mesh = object.mesh(geometry.sphere(1, 32, 16), material.meshStandard())
  const first = (await cuts.of(mesh))!
  cuts.hold(first, true)
  cuts.leave(mesh)
  await cuts.refined()
  assert.deepEqual(reread, [], 'no mesh to read again')
  assert.equal(await cuts.of(mesh), first, 'the one-level resource, still held')
  await cuts.refined()
  assert.deepEqual(reread, [mesh], 'refined once worn again')
  cuts.dispose()
})
