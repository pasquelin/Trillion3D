// A placement its parent stops composing (#1598) is unlinked during the world's write, before the
// frame keeps the poses it was drawn at: the host's pose, the one the cut last received — frames
// old where the parent moved alone —, is written over the composed one only as the cut syncs its
// tables (`runtime/runtimeWorlds.ts`, `rewriteUnlinked`), after the keep and before the cut; a cut
// grown in place of the running one writes those the running one had not written yet. On the
// selection's fixture over the kit's device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixtureSelection, kernelUniforms, packed } from './selection/selectionHelpers.fixture.ts'
import { createGpuDagSelection } from './selection/selection.ts'
import { mockDagDevice } from './selection/selection.fixture.ts'
import { hostStretches } from './hostStretches.fixture.ts'
import { dagFixture, wideCamera } from '../selection/dag.fixture.ts'
import { recordWordAt } from '../../gpu/core/recordTexture.fixture.ts'
import { WORLD_TABLE } from './worlds/worldTable.ts'
import type { GpuSelection } from '../../gpu/core/selection.ts'
import type { FakeTexture } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { viewTexture } from '../../../../../tests/kit/fakeDevice/fakeWorldPose.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

/** The words of `texture`, a table of the worlds' layout, as floats. */
const floats = (texture: FakeTexture) =>
  new Float32Array(texture.words!.buffer, texture.words!.byteOffset)

/** Word 0 of placement 0's matrix in `texture` — its scale along x, a word the cut reads. */
const scaleAt = (texture: FakeTexture) =>
  floats(texture)[recordWordAt(WORLD_TABLE, texture, 'Matrix', 0)]

/** The worlds' table of `selection`, and its kept poses'. */
const tablesOf = (selection: GpuSelection) => ({
  worlds: viewTexture(selection.worlds),
  kept: selection.poses.table.texture as unknown as FakeTexture,
})

type Uniforms = Parameters<GpuSelection['dispatch']>[0]

/** A frame of `selection` drawn: its poses kept as it opens, its parent composing placement 0 on
 *  the GPU at a scale the host never wrote, `composed` (the roots pass), then its cut. */
function drawComposed(selection: GpuSelection, uniforms: Uniforms, composed: number) {
  selection.keepPoses()
  selection.posesDrawn()
  selection.composedPlacement(0, true)
  const { worlds } = tablesOf(selection)
  floats(worlds)[recordWordAt(WORLD_TABLE, worlds, 'Matrix', 0)] = composed
  selection.worldsMovedOnGpu([0])
  selection.dispatch(uniforms)
}

test('a placement its parent stops composing keeps the pose it was drawn at, the host’s written as the cut syncs', async () => {
  const { dag, uniforms, selection } = await fixtureSelection()
  const host = dag.worlds[0],
    composed = Math.fround(host + 3)
  const { worlds, kept } = tablesOf(selection)
  drawComposed(selection, uniforms, composed)
  // The next frame's write unlinks it, before that frame keeps the poses the last one drew.
  selection.composedPlacement(0, false)
  selection.keepPoses()
  assert.equal(scaleAt(kept), composed, 'the pose it was drawn at')
  assert.equal(scaleAt(worlds), composed, 'nothing written before the frame draws')
  selection.posesDrawn()
  selection.dispatch(uniforms)
  assert.equal(scaleAt(worlds), host, 'the host’s pose, before the cut')
  selection.keepPoses()
  assert.equal(scaleAt(kept), host, 'kept by the next frame')
})

test('a cut grown in place of the running one writes the host’s pose of a placement the running one unlinked', async () => {
  installGpuGlobals()
  const { dag, roots } = packed(dagFixture())
  const uniforms = kernelUniforms(dag, roots, wideCamera(), 0)
  const { device } = mockDagDevice(dag)
  const cut = () => createGpuDagSelection(device, dag, { roots: hostStretches(dag) })
  const running = (await cut())!
  const host = dag.worlds[0],
    composed = Math.fround(host + 3)
  drawComposed(running, uniforms, composed)
  running.composedPlacement(0, false)
  // The grown cut replaces it in the next image's entry, before that image keeps its poses.
  const grown = (await cut())!
  // Its worlds of the placements both hold first, as an adoption takes them (`adoptCut`).
  grown.takeWorldsOf(running, dag.worlds)
  grown.keepPosesOf(running)
  running.dispose()
  const { worlds, kept } = tablesOf(grown)
  grown.keepPoses()
  assert.equal(scaleAt(kept), composed, 'the pose the running cut drew it at')
  grown.posesDrawn()
  grown.dispatch(uniforms)
  assert.equal(scaleAt(worlds), host, 'the host’s pose, before its first cut')
  grown.dispose()
})
