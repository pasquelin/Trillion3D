// A placement of a compiled model dressed in another material (`LoadedModel.setMaterial`) wears
// it in the image of the next frame, never an image without it: its rows draw from the sources its
// file made until the variants wearing the material draw, then from those alone
// (`models/placedMaterials.ts`), as a world's mesh given another material does
// (`restyleNextFrame.test.ts`). The variants join the session's cut in the change list of the frame
// that shows them (`contents.ts`, `handOver`, `joinLanded`), drawn with every page in its pool
// slot. The engine's own session over the mock device, on the full compile of the repository's
// garden (`models/compiledModel.fixture.ts`) placed as a model whose meshes its record draws —
// its partition and its HLOD actors left out: the cells' meshes keep their file's material, said by
// name (`noticeOverrideNotDrawn`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { LoadedModel, placementIndex } from './models/loadedModel.ts'
import { ModelMeshSource } from './models/modelMeshSource.ts'
import { compiledModel } from './models/compiledModel.fixture.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { heldThroughout, ledFrames, running, type World } from './restyle.fixture.ts'

/** Frames led from the dress. */
const FRAMES = 8
/** The slot dressed: the material its file gives most of the garden's rings. */
const SLOT = 0

/** The garden's record as a model whose meshes its record draws, each a source with a row per
 *  placement: no partition places them, and no HLOD actor stands for them — a placement made of a
 *  record holds the world roots its load kept (`keepWorldRoots`), none. */
async function gardenOfSources(t: Parameters<typeof compiledModel>[0]) {
  const { record } = await compiledModel(t, 'kinetic-garden')
  const links = [...record.scene.associations].map(([mesh, { meshes, primitives }]) => [
    mesh,
    { meshes, primitives },
  ])
  return new LoadedModel({
    ...record,
    scene: { ...record.scene, partitions: [], associations: new Map(links as never) },
  })
}

/** Whether `rows` draws `row`: live, every page resident. */
const drawsRow = (world: World, rows: PlacementRows | undefined, row: number) =>
  rows?.live[row] === 1 && !!world.runtime.explorer?.sourceResident?.(rows, row)

test('a placement of a model dressed in another material wears it in the image of the next frame, never an image without it', async (t) => {
  let opened: readonly DrawSource[] = []
  const world = engineWorld(t, (source) => (opened = source.scene.draws ?? []))
  const model = await gardenOfSources(t)
  world.scene.add(model)
  const row = () => placementIndex(model)
  const bases = () =>
    opened.filter(
      (source): source is ModelMeshSource =>
        source instanceof ModelMeshSource && !source.base && source.slot === SLOT,
    )
  await running(
    world,
    () => bases().length > 0 && bases().every((base) => drawsRow(world, base.rows, row())),
  )
  const paint = material.meshStandard({ color: 0xff0000 })
  const looks = () => {
    const worn = bases().map((base) => [...base.variants.values()][0])
    return {
      before: bases().every((base) => drawsRow(world, base.rows, row())),
      after: worn.every((variant) => drawsRow(world, variant?.rows, row())),
    }
  }
  const led = await ledFrames(world, () => model.setMaterial(SLOT, paint), looks, FRAMES)
  const first = led.findIndex(({ look }) => look === 'after')
  assert.equal(first, 1, `the dress first drawn at frame ${first}`)
  assert.deepEqual(heldThroughout(led, 1, 'the dress'), [], 'no frame held')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})
