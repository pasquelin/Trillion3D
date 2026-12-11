// A loaded model destroyed right after its page replaced it, in the same frame, is drawn as it
// stood — its rows, its cells — until its copy is drawn whole, then let go in the write that draws
// the copy, never read again: no image without either, none with both, no error, its rank given
// back once the world forgot it (`contents.ts`, `createModelWatch`), as the GPU scene deletes a
// primitive in the update that applies its removal. Destroyed with nothing in its place, it leaves at once; its world
// disposed meanwhile, its rank is given back all the same. The engine's own session over the mock
// device, on the full compiles of the repository's test scenes (`models/compiledModel.fixture.ts`),
// the copy's files coming slowly.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { placeModel, placementIndex } from './models/loadedModel.ts'
import { compiledModel, modelOfSources } from './models/compiledModel.fixture.ts'
import {
  drawingModel,
  handedOn,
  imagesOf,
  joinedIn,
  leftOf,
  namesIn,
  pageFrames,
  slowPages,
  SLOWLY,
} from './replaced.fixture.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

/** A world drawing a placement of the garden's record past its first (`model`), and that first:
 *  the placement's rank is the next one's once it is let go. */
async function gardenPlacement(t: TestContext) {
  let first: Awaited<ReturnType<typeof modelOfSources>> | undefined
  const drawing = await drawingModel(t, async () => {
    first = await modelOfSources(t, 'kinetic-garden')
    return placeModel(first)
  })
  return { ...drawing, first: first! }
}

test('a loaded model destroyed right after its replace is drawn as it stood until its copy draws, then let go: no gap, no error, its rank given back', async (t) => {
  // A placement of the garden's record past its first: its rank is the next placement's once let go.
  const { world, model, sources, draws, first } = await gardenPlacement(t)
  assert.equal(placementIndex(model), 1)
  const copy = await modelOfSources(t, 'skinned-figure')
  slowPages(t, world, sources)
  world.scene.remove(model)
  world.scene.add(copy)
  model.destroy()
  // Drawn still, as its change set is read and while it leaves: no ray meets it.
  assert.deepEqual(leftOf(world, model), [1], 'no ray meets it')
  const led = await pageFrames(world, () => [model, copy], draws, { ...SLOWLY, frames: 3 })
  assert.deepEqual(leftOf(world, model), [1], 'none while it leaves')
  appendAll(led, await pageFrames(world, () => [model, copy], draws, SLOWLY))
  handedOn(led, model, copy, 'destroyed')
  assert.deepEqual(leftOf(world, model), [], 'nothing left once its copy draws')
  await world.runtime.settled()
  assert.deepEqual(world.said.failed, [], 'no error')
  assert.equal(placementIndex(placeModel(first)), 1, 'its rank given back')
})

test('a loaded model of cells destroyed right after its replace keeps its cells drawn until its copy draws', async (t) => {
  const { world, model, sources, draws } = await drawingModel(t, () =>
    compiledModel(t, 'kinetic-garden'),
  )
  const copy = await modelOfSources(t, 'skinned-figure')
  slowPages(t, world, sources)
  world.scene.remove(model)
  world.scene.add(copy)
  model.destroy()
  handedOn(await pageFrames(world, () => [model, copy], draws, SLOWLY), model, copy, 'its cells')
  assert.deepEqual(world.said.failed, [], 'no error')
})

test('a loaded model destroyed with nothing in its place leaves at once, its rank given back', async (t) => {
  const { world, model, draws, first } = await gardenPlacement(t)
  model.destroy()
  const images = imagesOf(await pageFrames(world, () => [model], draws, { frames: 4 }))
  assert.deepEqual(
    images.slice(1).map((drawn) => drawn.length),
    [0, 0, 0],
    'gone from the image its destroy is read for',
  )
  await world.runtime.settled()
  assert.equal(placementIndex(placeModel(first)), 1, 'its rank given back')
  assert.deepEqual(world.said.failed, [], 'no error')
})

test('a world disposed while a model destroyed after its replace still draws gives its rank back', async (t) => {
  const { world, model, sources, draws, first } = await gardenPlacement(t)
  const copy = await modelOfSources(t, 'skinned-figure')
  slowPages(t, world, sources)
  world.scene.remove(model)
  world.scene.add(copy)
  model.destroy()
  const images = imagesOf(await pageFrames(world, () => [model, copy], draws, { frames: 3 }))
  assert.deepEqual(namesIn(images.at(-1), { model, copy }), ['model'], 'drawn still')
  world.runtime.dispose()
  assert.equal(placementIndex(placeModel(first)), 1, 'its rank given back')
})

test('a copy held hidden, destroyed once it joined, throws nothing: the model it replaced leaves with it', async (t) => {
  const { world, model, sources, draws } = await drawingModel(t, () =>
    modelOfSources(t, 'kinetic-garden'),
  )
  const copy = await modelOfSources(t, 'skinned-figure')
  slowPages(t, world, sources)
  world.scene.remove(model)
  world.scene.add(copy)
  await stepUntil(
    () => joinedIn(sources, copy),
    60,
    () => pageFrames(world, () => [model, copy], draws, { ...SLOWLY, frames: 1 }),
  )
  assert.ok(joinedIn(sources, copy), 'joined, held hidden')
  copy.destroy()
  assert.doesNotThrow(() => world.runtime.render())
  const images = imagesOf(await pageFrames(world, () => [model, copy], draws, { frames: 4 }))
  assert.deepEqual(images.at(-1)?.length, 0, 'neither drawn: the scene holds neither')
  assert.deepEqual(world.said.failed, [], 'no error')
})
