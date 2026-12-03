// A wait for the world's image (`runtime.drawable`, which `world.awaitPages` and a capture go
// through) waits for a mesh made in code still being cut: its one cut, with its coarser levels
// (`cuts.ts`), is the image the world will draw, and nothing is drawn of it before. The cut is held
// at the cut store it reads first (`cutStore.ts`), on the engine's own session over the mock device
// (`engineWorld`). Where a mesh was cut first on one level, then again with its levels, a page's
// first world — its page workers cold — was read on the one level (#1339); its cut is now one
// (#1606).
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { CutStore } from '../../geometry/runtime/cutStore.ts'
import { memoryCutStore, withCutStore } from '../../geometry/runtime/cutStore.fixture.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { awaitViewPages } from './session.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'

/** A display frame's span, and the most frames a step of the proof is led over. */
const FRAME_MS = 16,
  FRAMES = 60

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** A store in memory whose read of a cut waits for `release`; `asked` settles at the first. */
function holdingStore() {
  const store = memoryCutStore()
  let heard: (value: void) => void = () => {},
    release: (value: void) => void = () => {}
  const asked = new Promise<void>((settle) => (heard = settle)),
    released = new Promise<void>((settle) => (release = settle))
  const holding: CutStore = {
    async get(key) {
      if (key.includes('/cut/')) {
        heard()
        await released
      }
      return store.get(key)
    },
    put: (key, kept) => store.put(key, kept),
  }
  return { store: holding, asked, release }
}

/** Whether `world` draws `mesh` from its one cut, with its coarser levels. */
const fromLevels = (world: ReturnType<typeof engineWorld>, mesh: Mesh) =>
  (world.seatOf(mesh)?.batch.cut.runtime.primitive.structure?.groups.length ?? 0) > 0

test('a wait for the world’s image waits for a mesh still being cut with its levels', async (t) => {
  const { store, asked, release } = holdingStore()
  await withCutStore(store, async () => {
    try {
      const world = engineWorld(t)
      const mesh = object.mesh(geometry.sphere(1, 32, 16), material.meshStandard())
      world.scene.add(mesh)
      let ended = false
      void world.runtime.drawable().then(() => (ended = true))
      /** Frames led till `done`, `FRAMES` at most. */
      const lead = async (done: () => boolean) => {
        for (let frame = 0; frame < FRAMES && !done(); frame++) {
          world.runtime.render()
          await pause(FRAME_MS)
        }
      }
      await asked
      await lead(() => ended || world.draws(mesh))
      assert.equal(ended, false, 'the wait ended on a mesh still being cut')
      assert.equal(world.draws(mesh), false, 'nothing of it drawn before its cut')
      release()
      await lead(() => ended && world.draws(mesh))
      assert.ok(ended, `the wait ends once its cut landed: ${world.said.failed}`)
      assert.ok(fromLevels(world, mesh) && world.draws(mesh), 'and the mesh draws its levels')
    } finally {
      release()
    }
  })
})

// `world.awaitPages` ends on the mesh drawn from its cut, its row shown: read at once as the wait
// ends, no frame led at all — a world its page leads draws none while its page awaits.
test('world.awaitPages ends with the mesh drawn from its levels, no frame led', async (t) => {
  const { store, asked, release } = holdingStore()
  await withCutStore(store, async () => {
    try {
      const world = engineWorld(t)
      const mesh = object.mesh(geometry.sphere(1, 32, 16), material.meshStandard())
      world.scene.add(mesh)
      await asked
      const waited = awaitViewPages(world.runtime, () => world.runtime.explorer)
      release()
      await waited
      assert.ok(fromLevels(world, mesh), `drawn from its levels: ${world.said.failed}`)
      const seat = world.seatOf(mesh)!
      assert.equal(seat.batch.rows?.live[seat.row], 1, 'its row shown')
    } finally {
      release()
    }
  })
})
