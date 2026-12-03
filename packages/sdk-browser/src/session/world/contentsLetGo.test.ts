// A mesh the scene lost is let go by the change set that took it away, and by nothing else
// (`contents.ts`, `leaving.ts`): a read of it that lands after the frame's prologue took it away
// leaves it drawn till its copy draws; once let go, nothing of it is left to read — a headless
// world, which runs no resolve, holds none of the meshes its page made and dropped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { createWorldContents } from './contents.ts'

test('a mesh let go leaves nothing to read: a world that runs no resolve holds none it dropped', () => {
  const scene = object.group()
  const contents = createWorldContents(scene, createWorldNotices())
  for (let k = 0; k < 3; k++) {
    const mesh = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
    // Gained at one prologue, lost at the next: each one's take, no resolve between.
    scene.add(mesh)
    contents.changed(scene)
    contents.handOver()
    scene.remove(mesh)
    contents.changed(scene)
    contents.handOver()
  }
  assert.equal(contents.staleCount, 0, 'no mesh left to read')
  contents.cuts.dispose()
})

test('a mesh its change set keeps drawn stays seated as a read of it lands, till that set lets it go', async () => {
  const scene = object.group()
  const shaded = material.meshStandard()
  const kept = object.mesh(geometry.box(1, 1, 1), shaded),
    copy = object.mesh(geometry.sphere(1, 8, 6), shaded)
  scene.add(kept)
  const contents = createWorldContents(scene, createWorldNotices())
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  contents.plan()
  // Its geometry rewritten: a read of it on its way.
  kept.geometry = geometry.box(2, 1, 1)
  contents.stale(kept)
  const reading = contents.resolve()
  // Replaced before that read lands: the frame's prologue takes the change and keeps it drawn.
  scene.remove(kept)
  scene.add(copy)
  contents.changed(scene)
  contents.handOver()
  assert.ok(contents.leftBehind()?.includes(kept), 'drawn till its copy draws')
  await reading
  const seat = contents.seats.get(kept)
  assert.ok(seat && seat.row >= 0, 'still seated once its read landed')
  assert.equal(seat.batch.rows!.live[seat.row], 1, 'still drawn')
  contents.cuts.dispose()
})
