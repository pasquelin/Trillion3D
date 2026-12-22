// A copy held hidden while what it replaces draws (`leaving.ts`, `holdCopies`) merges in no cell: a
// merged cell shows whatever it holds, and would draw the copy beside what it replaces. Let go, the
// copy joins its group again and merges once quiet (`assemblies/`, `flip`).
import test from 'node:test'
import assert from 'node:assert/strict'
import '../../wasm/sdkWasm.fixture.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import type { Batch } from './batches.ts'
import { createWorldContents } from './contents.ts'
import type { ModelSession } from './models/modelJoin.ts'
import { families } from '../host/families.ts'
import { stepUntil, turns } from '../../../../../tests/kit/turns.ts'

test('a copy held hidden merges in no cell; let go, it merges once quiet', async (t) => {
  // The merge's code there before the first seat, its family's (`worldAssemblies.ts`): else the
  // copies held would merge in no cell for want of it, and the test prove nothing.
  await families.assemblies.load()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const now = new Float64Array(1)
  const scene = object.group(),
    paint = material.meshStandard()
  // What the copies replace casts in no shadow map: it joins no assembly of its own.
  const old = object.mesh(geometry.box(1, 1, 1), paint)
  old.castsShadowMaps = false
  scene.add(old)
  const contents = createWorldContents(scene, createWorldNotices(), now)
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  const batches = new Set<Batch>(contents.plan().batches)
  const pebble = geometry.box(0.5, 0.5, 0.5)
  const copies = [0, 2].map((x) => {
    const copy = object.mesh(pebble, paint)
    copy.position.x = x
    return copy
  })
  // The copies' batch joins and their pages land once `landed` — held hidden the while, never warmed
  // (`leaving.ts`, `WARMUP_FRAMES`) —; every other source's at once.
  let landed = false,
    land = () => {}
  const joins = new Promise<void>((go) => (land = go))
  const ofCopies = (batch: Batch) =>
    [...batch.wearers].some((mesh) => copies.includes(mesh as Mesh))
  const session: ModelSession = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: async (source) => {
      if (ofCopies(source as Batch)) await joins
      return void batches.add(source as Batch)
    },
    sourceResident: (rows) =>
      landed || ![...batches].some((batch) => batch.rows === rows && ofCopies(batch)),
  }
  // Frames 100 ms apart, the work between two let run: past the quiet window, a merge landed.
  const frames = async (count: number) => {
    for (let k = 0; k < count; k++) {
      now[0] += 100
      t.mock.timers.tick(100)
      await turns(5)
      await contents.resolve()
      contents.seat(session)
      contents.handOver(session)
      contents.assemblies.step(session)
    }
  }
  const live = (mesh: Mesh) => {
    const seat = contents.seats.get(mesh)
    return seat && seat.row >= 0 ? seat.batch.rows!.live[seat.row] : -1
  }
  const merged = () => [...batches].some((batch) => batch.key.startsWith('assembly:'))
  scene.remove(old)
  for (const copy of copies) scene.add(copy)
  contents.changed(scene)
  await frames(40)
  assert.deepEqual([live(old), ...copies.map(live), merged()], [1, 0, 0, false], 'held: no cell')
  landed = true
  land()
  // The cell is assembled beside the frames, in real time: a loaded machine answers it later.
  await frames(40)
  await stepUntil(merged, 100, frames, 10)
  assert.deepEqual([live(old), ...copies.map(live), merged()], [-1, 1, 1, true], 'let go: merged')
})
