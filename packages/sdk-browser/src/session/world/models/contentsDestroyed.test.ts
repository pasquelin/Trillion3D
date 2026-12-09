// A loaded model the world lists is watched for its destroy: dropped from the members at once, its
// rows hidden, the opening that follows never reading it; a world disposed watches it no more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { createWorldNotices } from '../../../diagnostic/world/worldNotices.ts'
import { createWorldContents } from '../contents.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { placeModel, placementIndex } from './loadedModel.ts'

/** A world's contents that read a scene holding a model placed twice. */
async function read() {
  const scene = object.group()
  const first = loadedModel(meshLinks(1)).loaded,
    second = placeModel(first)
  scene.add(first, second)
  const contents = createWorldContents(scene, createWorldNotices())
  contents.changed(scene)
  await contents.resolve()
  return { contents, first, second }
}

test('a model destroyed since the scene was read leaves the members at once; the opening skips it', async () => {
  const { contents, second } = await read()
  assert.equal(contents.loaded.size, 2, 'both read')
  let asked = 0
  contents.watch.asked = () => void asked++
  const revision = contents.placed.revision
  second.destroy()
  assert.equal(contents.loaded.has(second), false)
  assert.equal(asked, 1, 'the reconcile that forgets it asked')
  assert.notEqual(contents.placed.revision, revision, 'what the engine resolves targets by moved')
  assert.deepEqual(contents.plan().models.length, 1)
})

// A world disposed before a placement's destroy, or between the destroy and its next reconcile.
for (const [name, disposedFirst] of [
  ['a world disposed watches its models no more: they owe it nothing', true],
  ['a world disposed between a destroy and its next reconcile gives the rank back', false],
] as const)
  test(name, async () => {
    const { contents, first, second } = await read()
    if (disposedFirst) contents.dispose()
    second.destroy()
    if (!disposedFirst) contents.dispose()
    assert.equal(placementIndex(placeModel(first)), 1, 'its rank given back')
  })
