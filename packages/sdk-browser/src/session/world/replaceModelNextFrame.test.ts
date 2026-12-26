// A loaded model its page replaces in one frame — removed, and its copy added before the frame, as
// an editor reloads a model, rebuilds it or swaps its file — is in every image, never beside its
// copy: the frame's changes that took it away and brought the copy are applied together
// (`leaving.ts`), the model drawn as it stands until its copy draws — joined, then every page of it
// resident, or warmed `WARMUP_FRAMES` frames and drawn coarse first (`ModelJoins.arrival`) —, then
// parked in the write that draws the copy, as the GPU scene applies the removals and the adds queued
// between two frames together. Frames are led as a page leads them, each read for
// the models it draws (`replaced.fixture.ts`): led faster than the copy joins and its pages arrive,
// then once it is done (`runtime.settled`). The engine's own session over the mock device, on the
// full compiles of the repository's test scenes, each a model whose meshes its record draws
// (`models/compiledModel.fixture.ts`). Mutant: the frame's prologue takes nothing the resolutions
// left (`contents.ts`, `handOver`) — a removal landing while a resolution still reads waits for the
// next one, and an image draws the model beside its copy.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { placeModel, type LoadedModel } from './models/loadedModel.ts'
import { ModelMeshSource } from './models/modelMeshSource.ts'
import { compiledModel, modelOfSources } from './models/compiledModel.fixture.ts'
import type { World } from './restyle.fixture.ts'
import {
  askedOn,
  drawingModel,
  drawnIn,
  eachReadApart,
  handedOn,
  imagesOf,
  joinedIn,
  leftOf,
  namesIn,
  latePages,
  pageFrames,
  slowPages,
  slowRead,
  SLOWLY,
} from './replaced.fixture.ts'

type Context = Parameters<typeof modelOfSources>[0]

/** The scene most models are: the garden. */
const GARDEN = 'kinetic-garden'

/** The garden's full compile as a model whose meshes its record draws, read when called. */
const garden = (t: Context) => () => modelOfSources(t, GARDEN)

/** `node` replaced in `world` by `copy`, in one frame. */
function replace(world: World, node: Object3D, copy: Object3D) {
  world.scene.remove(node)
  world.scene.add(copy)
}

/** The sources a partition's cells place rows of. */
const cellsOnly = (source: DrawSource) => !(source instanceof ModelMeshSource)

/** How a copy's pages come: its files slowly, every page late (`slowPages`), or the pages its cells
 *  place late (`latePages`). */
type Coming = (t: Context, world: World, sources: readonly DrawSource[]) => void

/** A copy: what it is, the scene of the model it replaces, how it is made of that model, and how
 *  its pages come, when not at once. */
type Copy = [string, string, (t: Context, model: LoadedModel) => Promise<LoadedModel>, Coming?]

/** What a model is replaced by: another placement of its file — what `scene.load` gives for a
 *  manifest read already, a reload —, its file read anew, another file, another whose pages come
 *  slowly, another whose cells place it, theirs landing late. */
const COPIES: Copy[] = [
  ['another placement of its file', GARDEN, async (_, model) => placeModel(model)],
  ['its file read anew', GARDEN, (t) => modelOfSources(t, GARDEN)],
  ['another file', GARDEN, (t) => modelOfSources(t, 'skinned-figure')],
  ['another file, slowly', GARDEN, (t) => modelOfSources(t, 'hair-strands'), slowPages],
  [
    'a file of cells, its cells late',
    'skinned-figure',
    (t) => compiledModel(t, GARDEN),
    (_, world, sources) => latePages(world, sources, cellsOnly),
  ],
]

test('a loaded model replaced by its copy in one frame is in every image a loaded page draws, its copy once it draws, never both', async (t) => {
  for (const [what, scene, copyOf, coming] of COPIES) {
    const { world, model, sources, draws } = await drawingModel(t, () => modelOfSources(t, scene))
    const copy = await copyOf(t, model)
    coming?.(t, world, sources)
    replace(world, model, copy)
    const led = await pageFrames(world, () => [model, copy], draws, coming && SLOWLY)
    handedOn(led, model, copy, what)
    askedOn(led, copy, what)
    await world.runtime.settled()
    const settled = drawnIn(world, [model, copy], draws)
    assert.deepEqual(namesIn(settled, { model, copy }), ['copy'], `${what}: the copy once settled`)
    assert.deepEqual([world.said.refused, world.said.failed], [[], []], `${what}: nothing refused`)
  }
})

/** How a page makes the changes of one frame that replace a model: each read by a resolution of
 *  its own — as `scene.load` adds the model it read, the page removing the old one once it
 *  resolved —, or the removal read after frames ran: a mesh the first resolution read still read
 *  (`slowRead`) while another landed, till the copy joined, its pages still to come. */
type Order = (
  t: Context,
  world: World,
  model: LoadedModel,
  copy: LoadedModel,
  sources: readonly DrawSource[],
) => Promise<void>

const ORDERS: [string, Order][] = [
  ['each change read apart', (_, world, model, copy) => eachReadApart(world, model, copy)],
  [
    'the removal read after frames ran',
    async (t, world, model, copy, sources) => {
      const slow = object.mesh(geometry.sphere(1, 16, 8), material.meshStandard()),
        read = slowRead(t, world, slow, () => joinedIn(sources, copy))
      world.scene.add(copy, object.mesh(geometry.box(1, 1, 1), material.meshStandard()), slow)
      // The sphere's read runs at its turn of the main thread, a task or more after its resolution
      // asked it (`createReadTurns`): the removal lands once it is held, the copy not joined yet.
      assert.ok(await read.begun(), 'the sphere read slowly')
      assert.ok(!joinedIn(sources, copy), 'the copy not joined yet')
      world.scene.remove(model)
      assert.ok(read.held(), 'the sphere read slowly')
    },
  ],
]

test('the changes a page makes before a frame are one change set, however its resolutions read them: no image without either model, none with both', async (t) => {
  for (const [what, change] of ORDERS) {
    const { world, model, sources, draws } = await drawingModel(t, garden(t))
    const copy = await modelOfSources(t, 'hair-strands')
    slowPages(t, world, sources)
    await change(t, world, model, copy, sources)
    handedOn(await pageFrames(world, () => [model, copy], draws, SLOWLY), model, copy, what)
  }
})

/** What a page writes of a model in the frame it replaces it, before it does. */
const TOUCHES: [string, (model: LoadedModel) => void][] = [
  ['moved', (model) => void (model.position.x += 0.01)],
  [
    'hidden then shown',
    (model) => {
      model.visible = false
      model.visible = true
    },
  ],
]

test('a loaded model moved, or hidden then shown, in the frame it is replaced stays drawn as it stood until its copy draws, no ray meeting it', async (t) => {
  for (const [what, touch] of TOUCHES) {
    const { world, model, sources, draws } = await drawingModel(t, garden(t))
    const copy = await modelOfSources(t, 'hair-strands')
    slowPages(t, world, sources)
    touch(model)
    replace(world, model, copy)
    const led = await pageFrames(world, () => [model, copy], draws, { ...SLOWLY, frames: 3 })
    assert.deepEqual(leftOf(world, model), [0], `${what}: no ray meets it`)
    appendAll(led, await pageFrames(world, () => [model, copy], draws, SLOWLY))
    handedOn(led, model, copy, what)
    assert.deepEqual(leftOf(world, model), [], `${what}: nothing left once its copy draws`)
  }
})

// Mutant: `keeps` out of `handDressesOver` (`models/placedMaterials.ts`), red: neither model from
// the image its new material lands in.
test('a loaded model given another material, then replaced before that material draws, stays drawn as it stood until its copy draws (#1833)', async (t) => {
  const { world, model, sources, draws } = await drawingModel(t, garden(t))
  const copy = await modelOfSources(t, 'hair-strands')
  slowPages(t, world, sources)
  // The pages of the new material's sources land in the frame that replaces the model, no sooner.
  const variants = () =>
    sources.filter((source) => source instanceof ModelMeshSource && !!source.base)
  const explorer = world.runtime.explorer!,
    resident = explorer.sourceResident!
  let landed = false
  explorer.sourceResident = (rows, row) =>
    (landed || variants().every((source) => source.rows !== rows)) && resident(rows, row)
  model.setMaterial(0, material.meshStandard({ color: 0xff0000 }))
  const led = await pageFrames(world, () => [model, copy], draws, SLOWLY)
  assert.ok(variants().length > 0, 'the sources of its new material joined')
  replace(world, model, copy)
  landed = true
  appendAll(led, await pageFrames(world, () => [model, copy], draws, SLOWLY))
  handedOn(led, model, copy, 'dressed')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})

test('a loaded model a change list only takes away leaves at once; one replaced by a mesh, or a mesh by one, is drawn until it draws', async (t) => {
  const { world, model, sources, draws } = await drawingModel(t, garden(t))
  const mesh = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
  replace(world, model, mesh)
  handedOn(await pageFrames(world, () => [model, mesh], draws), model, mesh, 'a mesh')
  const back = await modelOfSources(t, 'skinned-figure')
  slowPages(t, world, sources)
  replace(world, mesh, back)
  const led = await pageFrames(world, () => [mesh, back], draws, SLOWLY)
  handedOn(led, mesh, back, 'a model in a mesh’s place')
  // Taken away alone: gone from the first image after its change list is read, the first.
  world.scene.remove(back)
  const gone = imagesOf(await pageFrames(world, () => [back], draws, { frames: 4 }))
  assert.deepEqual(
    gone.slice(1).map((drawn) => drawn.length),
    [0, 0, 0],
    'gone at once',
  )
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})

test('a loaded model brought back while it leaves stays in every image, its copy let go', async (t) => {
  const { world, model, sources, draws } = await drawingModel(t, garden(t))
  const copy = await modelOfSources(t, 'hair-strands')
  slowPages(t, world, sources)
  replace(world, model, copy)
  // Undone before its copy drew: the model never leaves an image.
  await pageFrames(world, () => [model, copy], draws, { frames: 2 })
  replace(world, copy, model)
  const undone = imagesOf(await pageFrames(world, () => [model, copy], draws, SLOWLY))
  assert.ok(
    undone.every((drawn) => drawn.length === 1 && drawn[0] === model),
    'the model in every image',
  )
  await world.runtime.settled()
  const settled = drawnIn(world, [model, copy], draws)
  assert.deepEqual(namesIn(settled, { model, copy }), ['model'], 'the model once settled')
})

/** How a copy's join ends short: the session refuses its sources, or their join throws. */
const ENDS: [string, () => Promise<string | undefined>][] = [
  ['refused', async () => 'no room for the proof'],
  ['failed', () => Promise.reject(new Error('the join broke for the proof'))],
]

test('a copy whose join the session refuses or that fails ends the wait: the model it replaces leaves, the copy said by name', async (t) => {
  for (const [what, joins] of ENDS) {
    const { world, model, draws } = await drawingModel(t, garden(t))
    const copy = await modelOfSources(t, 'skinned-figure')
    world.runtime.explorer!.addPlacements = joins
    replace(world, model, copy)
    const images = imagesOf(await pageFrames(world, () => [model, copy], draws))
    const left = images.findIndex((drawn) => drawn.length === 0)
    assert.ok(left > 0, `${what}: drawn until the copy's join ends, gone at image ${left}`)
    assert.ok(
      images.every((drawn, at) => drawn.length === (at < left ? 1 : 0) && drawn[0] !== copy),
      `${what}: the model until then, then neither`,
    )
    assert.ok(
      world.said.refused.some((said) => said.startsWith(`the model ${copy.record.manifestUrl}`)),
      `${what}: the copy said by name`,
    )
  }
})

test('a copy whose pages failed for good ends the wait: the model it replaces leaves, never held for them', async (t) => {
  const { world, model, draws } = await drawingModel(t, garden(t))
  const copy = await modelOfSources(t, 'hair-strands')
  // Its pages' file answers 404 from now on: given up for good.
  const served = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (...asked: Parameters<typeof fetch>) =>
    String(asked[0]).includes('/hair-strands/')
      ? new Response(null, { status: 404 })
      : served(...asked),
  )
  replace(world, model, copy)
  const images = imagesOf(await pageFrames(world, () => [model, copy], draws, SLOWLY))
  assert.equal(namesIn(images.at(-1), { model, copy })?.includes('model'), false, 'gone')
})

test('a session opened while a model leaves, removed or destroyed, draws it in no image, its file drawn still', async (t) => {
  for (const destroyed of [false, true]) {
    const what = destroyed ? 'destroyed' : 'removed'
    const { world, model, sources, draws } = await drawingModel(t, garden(t))
    // Another placement of its file stays: the next session opens on the sources its rows are.
    world.scene.add(placeModel(model))
    await world.runtime.settled()
    const copy = await modelOfSources(t, 'hair-strands')
    slowPages(t, world, sources)
    const joined = sources.length
    replace(world, model, copy)
    if (destroyed) model.destroy()
    await pageFrames(world, () => [model, copy], draws, { frames: 2 })
    world.runtime.renew('option')
    assert.ok(await world.runtime.opened(), `${what}: a session opened`)
    // The next session streams the copy's pages anew: they land late there too.
    const again: DrawSource[] = []
    latePages(world, again)
    appendAll(again, sources.slice(joined))
    const images = imagesOf(await pageFrames(world, () => [model, copy], draws, SLOWLY))
    assert.ok(
      images.every((drawn) => !drawn.includes(model)),
      `${what}: the model in no image of the next session`,
    )
    assert.deepEqual(namesIn(images.at(-1), { model, copy }), ['copy'], `${what}: the copy drawn`)
    assert.deepEqual(world.said.failed, [], `${what}: nothing failed`)
  }
})
