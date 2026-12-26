// A node added with a material changed before it is drawn — a loaded model given one by `setMaterial`,
// a mesh whose material is set anew — is first drawn in the material it was asked in, never in the
// one before, whether it is added alone or replaces another, which stays drawn till then
// (`leaving.ts`, `unseen.ts`). The pages of the first material are there; those of the new one land
// late. The engine's own session over the mock device (`engineWorld`), its frames led as a page
// leads them (`replaced.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { meshes } from '../../scene/meshes.ts'
import { placementIndex, type LoadedModel } from './models/loadedModel.ts'
import { ModelMeshSource } from './models/modelMeshSource.ts'
import { modelOfSources } from './models/compiledModel.fixture.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { drawingModel, drawnIn, meshSeen, pageFrames } from './replaced.fixture.ts'
import { running, type World } from './restyle.fixture.ts'

const red = () => material.meshStandard({ color: 0xff0000 })

/** The looks a node is drawn in: its first material's, the one it was asked in, both or none. */
type Look = 'before' | 'after' | 'both' | 'none'

const lookOf = (before: boolean, after: boolean): Look =>
  before ? (after ? 'both' : 'before') : after ? 'after' : 'none'

/** From now on the rows `late` names miss their pages until the returned call lands them. */
function lateRows(world: World, late: (rows: PlacementRows) => boolean) {
  const explorer = world.runtime.explorer!,
    resident = explorer.sourceResident!.bind(explorer),
    pages = explorer.sourcePages!.bind(explorer),
    asked = explorer.sourceAsked!.bind(explorer)
  let landed = false
  const missing = (rows: PlacementRows) => !landed && late(rows)
  explorer.sourceResident = (rows, row) => !missing(rows) && resident(rows, row)
  explorer.sourcePages = (rows, row) => (missing(rows) ? 'missing' : pages(rows, row))
  explorer.sourceAsked = (rows, row) => (missing(rows) ? 'waiting' : asked(rows, row))
  return () => void (landed = true)
}

/** The looks each image draws: `old`, what the node replaces, if anything, then the node's own;
 *  the pages of its new material landing halfway. */
async function looksLed(world: World, land: () => void, old: () => boolean, look: () => Look) {
  const seen: { old: boolean; look: Look }[] = []
  const read = () => (seen.push({ old: old(), look: look() }), false as const)
  // Read as each frame ends, where it drew an image.
  await pageFrames(world, () => [0], read)
  land()
  await pageFrames(world, () => [0], read)
  return seen
}

/** Every image draws what is replaced, whole, or the node in the material it was asked in. */
function firstInAsked(seen: { old: boolean; look: Look }[], replaces: boolean, what: string) {
  seen.forEach(({ old, look }, at) => {
    assert.ok(look === 'none' || look === 'after', `${what}: image ${at} draws it ${look}`)
    if (replaces) assert.equal(old, look === 'none', `${what}: image ${at} draws one of them`)
  })
  assert.equal(seen.at(-1)?.look, 'after', `${what}: drawn in the end`)
}

/** How `world` draws `copy` in the slot it was dressed in, from `sources`. */
function modelLook(sources: readonly DrawSource[], copy: LoadedModel, slot: number) {
  const graph = new Set<object>(meshes(copy.record.scene.source)),
    row = placementIndex(copy)
  const live = (variant: boolean) =>
    [...new Set(sources)].some(
      (source) =>
        source instanceof ModelMeshSource &&
        source.slot === slot &&
        !!source.base === variant &&
        [...(source.rows.sourceModels ?? [])].some((mesh) => graph.has(mesh)) &&
        source.rows.live[row] === 1,
    )
  return lookOf(live(false), live(true))
}

test('a loaded model added with another material is first drawn in it, alone or in the place of another (#1836)', async (t) => {
  for (const replaces of [true, false]) {
    const what = replaces ? 'in the place of another' : 'added alone'
    const { world, model, sources, draws } = await drawingModel(t, () =>
      modelOfSources(t, 'kinetic-garden'),
    )
    const copy = await modelOfSources(t, 'kinetic-garden')
    const land = lateRows(world, (rows) =>
      sources.some((of) => of instanceof ModelMeshSource && !!of.base && of.rows === rows),
    )
    if (replaces) world.scene.remove(model)
    world.scene.add(copy)
    copy.setMaterial(0, red())
    const look = () => modelLook(sources, copy, 0)
    const seen = await looksLed(world, land, () => draws(model) === true, look)
    firstInAsked(seen, replaces, what)
    assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
  }
})

test('a mesh given another material before it is drawn is first drawn in it, alone or in the place of another (#1836)', async (t) => {
  for (const replaces of [true, false]) {
    const what = replaces ? 'in the place of another' : 'added alone'
    const world = engineWorld(t)
    const old = object.mesh(geometry.box(1, 1, 1), material.meshStandard()),
      first = material.meshStandard({ color: 0x00ff00 }),
      copy: Mesh = object.mesh(geometry.sphere(1, 16, 8), first)
    world.scene.add(old)
    await running(world, () => world.draws(old))
    if (replaces) world.scene.remove(old)
    world.scene.add(copy)
    // Seated in its first material, its batch handed to the session, no image led yet.
    while (!world.seatOf(copy)) await new Promise((settle) => setTimeout(settle, 1))
    const before = world.seatOf(copy)!.batch
    const land = lateRows(world, (rows) => {
      const { rows: file } = before
      return rows !== file && rows !== world.seatOf(old)?.batch.rows
    })
    copy.material = red()
    const look = () => {
      const seat = world.seatOf(copy)
      const live = !!seat?.batch.rows && seat.batch.rows.live[seat.row] === 1
      return lookOf(live && seat.batch === before, live && seat.batch !== before)
    }
    const seen = await looksLed(world, land, () => meshSeen(world)(old) === true, look)
    firstInAsked(seen, replaces, what)
    assert.deepEqual(drawnIn(world, [copy], meshSeen(world)) ?? [copy], [copy], 'drawn whole')
    assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
  }
})
