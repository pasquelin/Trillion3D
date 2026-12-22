// A view aside cut alone reads the tables as the main view's cut would: what moved since the last
// cut — a placement parked, a placement put in its HLOD 0 cell — reaches them before it encodes
// (`runtime/runtime.ts`, `syncTables`). On a generated field of 400 placements under its tree, and on the
// generated world of three HLOD 0 cells beside twelve placements.
import test from 'node:test'
import assert from 'node:assert/strict'
import { packDagSelection } from './pack/pack.ts'
import { LINK_WORDS, type WorldChain } from './worlds/worldLinks.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { createDagResources } from './resources.ts'
import { createDagRuntime } from './runtime/runtime.ts'
import type { RootsOnGpu } from './runtime/runtimeOps.ts'
import { placementField } from './placement/placementTree.fixture.ts'
import { ruleDag } from '../cut/cutRule.fixture.ts'
import { worldDag } from '../hlod/worldHlod.fixture.ts'
import { createSelectionUniforms } from '../../gpu/core/selection.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { DagRoot } from './types.ts'
import { hostStretches } from './hostStretches.fixture.ts'

/** The followed selection over `roots`, its view aside made and its regions asked by one main
 *  image; `side`: one image of the view aside alone. Its tree's leaves are the GPU's one writer's
 *  (`../../placement/tree/treeLeaves.ts`), here one that records the placements each fit names. */
async function asideOver(roots: DagRoot[], chain?: WorldChain) {
  const packed = packDagSelection(roots, undefined, chain),
    gpu = fakeDevice({ ...BACKEND, packed })
  const named: number[][] = []
  const onGpu: RootsOnGpu = {
    roots: hostStretches(packed).roots,
    leaves: {
      ready: () => true,
      encode: (_encoder, _tables, { ranks, count }) =>
        void named.push(Array.from(ranks.subarray(0, count))),
    },
  }
  const resources = (await createDagResources(gpu.device, packed))!
  const selection = createDagRuntime(resources, onGpu)
  const aside = selection.aside()
  const uniforms = { ...createSelectionUniforms(), pixelError: 1 }
  selection.dispatch(uniforms)
  await selection.flush()
  /** One image of `view` aside alone, its eye `x` metres along. */
  const image = async (view: typeof aside, x = 0) => {
    const encoder = gpu.device.createCommandEncoder()
    const cameraWorld: [number, number, number] = [x, 0, 0]
    view.dispatch({ ...uniforms, cameraWorld, pixelError: 2 }, encoder)?.(true)
    gpu.device.queue.submit([encoder.finish()])
    await view.flush()
  }
  const side = () => image(aside)
  return { packed, resources, selection, side, image, gpu, named }
}

const bytes = (view: ArrayBufferView, from = 0, to = view.byteLength) =>
  new Uint8Array(view.buffer, view.byteOffset + from, to - from)

test('a view aside cut alone reads the tree refitted and the root word of a parked placement', async () => {
  const roots = placementField(20, 6)
  const { packed, resources, selection, side, gpu, named } = await asideOver(roots)
  // The field's far corner moved a kilometre on: its leaf is named to the GPU's writer of leaves,
  // and the GPU refit of its group and the nodes above it is encoded in the aside cut's own command
  // buffer.
  const next = packed.worlds.slice()
  ;(roots[399].world.elements as Float64Array)[12] += 1000
  next[399 * 16 + 12] += 1000
  selection.updateWorlds(next, Int32Array.of(399))
  selection.parkWorld(5, true)
  const sent = named.length,
    refits = () =>
      gpu.commands.filter((c) => c === 'compute Trillion3D placement tree refit').length
  await side()
  assert.ok(
    named.slice(sent).some((ranks) => ranks.includes(399)),
    'the moved placement’s leaf written',
  )
  assert.ok(refits() > 0, 'the tree refit pass encoded')
  // The frame words' first row of records holds the field's 400 placements, as the host laid them.
  const words = (resources.frames.rows.texture as unknown as { words: Uint32Array }).words,
    rows = bytes(resources.frameData)
  assert.deepEqual(bytes(words, 0, rows.byteLength), rows, 'the parked root word sent')
})

test('a view aside cut alone reads the links of placements put in their cells since', async () => {
  const world = worldDag(),
    manifest = ruleDag(8) as unknown as DagRoot
  const roots = [...Array.from({ length: 12 }, () => manifest), ...(world.actors as never[])]
  const { packed, resources, selection, side } = await asideOver(roots, world.chain)
  for (let w = 4; w < 7; w++) selection.placeInCell(w, w - 4)
  await side()
  const { links, linkBase } = packed.world!
  // The cold words, one a record, laid as the packing laid them (`cut/cutTables.ts`).
  const cold = (resources.cutTables.cold.texture as unknown as { words: Uint32Array }).words
  for (let w = 4; w < 7; w++)
    for (let k = 0; k < LINK_WORDS; k++) {
      const at = w * LINK_WORDS + k
      assert.equal(cold[linkBase + at], links[at], `placement ${w}`)
    }
  // Each its cell, its instance and no file.
  assert.deepEqual(
    [...links.subarray(4 * LINK_WORDS, 7 * LINK_WORDS)],
    [0, 0, NO_INDEX, 1, 0, NO_INDEX, 2, 0, NO_INDEX],
  )
})
