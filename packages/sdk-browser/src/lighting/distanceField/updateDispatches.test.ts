// An update of the global field dispatches each stage once for every clipmap it updates, however
// many: a dispatch costs the GPU its launch (some 3.6 µs a pass on the boss's machine), and an update
// of six clipmaps dispatched each stage six times — the culling's tiles and cells, the allocation,
// the lists' arguments, the composition, the coverage, the object grid, five mip steps each —, the
// frames that composite the moving placements at once in every clipmap paying it. Red at the base:
// each stage was dispatched once a clipmap, and each clipmap's culling grid headers cleared apart.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { GLOBAL_DISTANCE_FIELD_RULES } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import {
  numClipmaps,
  GLOBAL_DISTANCE_FIELD_MIP_PROPAGATION_STEPS as MIP_STEPS,
} from '../../../../sdk-core/src/lighting/globalDistanceField.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { CLIP_BLOCK, CLIP_BLOCK_BYTES } from './clipmapBlock.ts'
import { disposeDistanceFields, encodeDistanceFields } from './frame.ts'
import { rig } from './frameRig.fixture.ts'
import { mipRows } from './globalUpdate.ts'
import { MIP_BLOCK, MIP_BLOCK_BYTES, MIP_ENTRIES } from './mipWgsl.ts'
import type { ClipmapPlan } from './updateRegions.ts'

/** The labels of the update's passes, the static meshes' and the movable ones'. */
const UPDATE = 'Trillion3D global distance field update'

test('an update dispatches each stage once for all the clipmaps it composites, the mip once a step', async (t) => {
  const seen = rig(3)
  t.after(() => disposeDistanceFields(seen.rt))
  const clipmaps = numClipmaps(resolveSettings(GLOBAL_DISTANCE_FIELD_RULES, {}))
  assert.ok(clipmaps > 1, `${clipmaps} clipmaps`)
  const run = seen.rt.run as { frame: number }
  const cam = { eye: [0, 0, 0] } as unknown as EngineCamera
  // The images until the field's pipelines are made answer nothing; the first composite is whole:
  // every clipmap of each cache in its pass.
  const { device } = seen.gpu
  let from = 0,
    whole = false
  for (let image = 0; image < 8 && !whole; image++) {
    run.frame++
    from = seen.gpu.dispatches.length
    whole = encodeDistanceFields(seen.rt, device, device.createCommandEncoder(), cam, undefined)
    await 0
  }
  assert.ok(whole, 'the field composited whole')
  const passes = new Map<number, string[]>()
  for (const { pass, entryPoint } of seen.gpu.dispatches.slice(from)) {
    const label = seen.gpu.passDescriptors[pass]?.label ?? ''
    if (label.startsWith(UPDATE)) passes.set(pass, [...(passes.get(pass) ?? []), entryPoint])
  }
  assert.equal(passes.size, 2, 'the static meshes’ pass and the movable ones’')
  for (const [pass, entries] of passes) {
    const label = seen.gpu.passDescriptors[pass]?.label
    const counts = new Map<string, number>()
    for (const entry of entries) counts.set(entry, (counts.get(entry) ?? 0) + 1)
    for (const [entry, count] of counts)
      assert.equal(count, entry === MIP_ENTRIES.propagate ? MIP_STEPS : 1, `${label}: ${entry}`)
  }
  // No clear of each clipmap's culling grid: a stage reads the header of a cell it listed alone.
  const grids = seen.gpu.clears.filter(
    ({ buffer }) => buffer.label === 'Trillion3D global distance field culling grids',
  )
  assert.deepEqual(grids, [])
})

test("a pass's clipmaps' blocks, and a mip step's, are 256 bytes each: the arrays the shaders read stride by them", () => {
  assert.equal(CLIP_BLOCK.words * 4, CLIP_BLOCK_BYTES)
  assert.equal(MIP_BLOCK.words * 4, MIP_BLOCK_BYTES)
})

test("a mip step's dispatch stacks every clipmap's box, each from its own rows, a thread finding its box", () => {
  const SIZE = 63
  const plan = (mipBox: number[] | undefined) => ({ mipBox }) as unknown as ClipmapPlan
  const active = [
    plan(undefined),
    plan([10, 20, 5, 30, 25, 11]),
    plan([0, 0, 0, 0, 4, 4]),
    plan([40, 2, 50, 63, 9, 63]),
  ]
  const rows = mipRows(active, SIZE)
  assert.deepEqual(rows.zFirst, [0, 64, 72, 72])
  assert.deepEqual(rows.size, [SIZE, SIZE, 88])
  assert.equal(rows.empty, false)
  // The box a row's thread takes: the last one starting at or under it, as the kernel finds it.
  const boxOf = (z: number) => rows.zFirst.reduce((found, first, k) => (z >= first ? k : found), 0)
  const depth = [SIZE, 6, 0, 13]
  for (let k = 0; k < active.length; k++)
    for (let z = rows.zFirst[k]; z < rows.zFirst[k] + depth[k]; z++)
      assert.equal(boxOf(z), k, `row ${z} of box ${k}`)
  assert.equal(mipRows([plan([3, 3, 3, 3, 9, 9])], SIZE).empty, true, 'no voxel, no dispatch')
})
