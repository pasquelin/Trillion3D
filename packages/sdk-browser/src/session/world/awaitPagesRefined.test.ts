// A wait for the world's image (`runtime.drawable`, which `world.awaitPages` and a capture go
// through) waits for the coarser levels of a mesh still being cut (`cuts.ts`, `refine`): drawn on
// its one level until they land, the mesh is not the image the world will draw. A page's first world
// — its page workers cold — was read so, where a later world of the same scene was read on the
// coarser levels. The refinement is held at the cut store it reads first (`cutStore.ts`), on the
// engine's own session over the mock device (`engineWorld`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { CutStore } from '../../geometry/runtime/cutStore.ts'
import { memoryCutStore, withCutStore } from '../../geometry/runtime/cutStore.fixture.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { awaitViewPages } from './session.ts'

/** A display frame's span, and the most frames a step of the proof is led over. */
const FRAME_MS = 16,
  FRAMES = 60

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** A store in memory whose reads of a cut past the first wait for `release`: a mesh's first cut
 *  reads it once, its coarser levels next — `asked` settles then. */
function holdingStore() {
  const store = memoryCutStore()
  let cuts = 0,
    heard: (value: void) => void = () => {},
    release: (value: void) => void = () => {}
  const asked = new Promise<void>((settle) => (heard = settle)),
    released = new Promise<void>((settle) => (release = settle))
  const holding: CutStore = {
    async get(key) {
      if (key.includes('/cut/') && ++cuts > 1) {
        heard()
        await released
      }
      return store.get(key)
    },
    put: (key, kept) => store.put(key, kept),
  }
  return { store: holding, asked, release }
}

test('a wait for the world’s image waits for a mesh’s coarser levels still being cut', async (t) => {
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
      await lead(() => world.draws(mesh))
      assert.ok(world.draws(mesh), `the mesh draws on its one level: ${world.said.failed}`)
      await lead(() => ended)
      assert.equal(ended, false, 'the wait ended on a mesh whose coarser levels are on their way')
      release()
      const refined = () => !!world.seatOf(mesh)?.batch.cut.key.endsWith('/levels')
      await lead(() => ended && refined() && world.draws(mesh))
      assert.ok(ended, 'the wait ends once its coarser levels landed')
      assert.ok(refined() && world.draws(mesh), 'and the mesh draws on them')
    } finally {
      release()
    }
  })
})

// `world.awaitPages` ends on the mesh drawn from its coarser levels, not on them joined hidden while
// the mesh still draws its one level: its hand-over waits on the new row's pages (`seats.ts`), which
// the wait's own passes step (`handingOf`). Read at once as the wait ends, no frame led at all: a
// world its page leads draws none while its page awaits.
test('world.awaitPages ends with the mesh handed over to its coarser levels, no frame led', async (t) => {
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
      const seat = world.seatOf(mesh)
      assert.ok(
        seat?.batch.cut.key.endsWith('/levels'),
        `drawn from its levels: ${world.said.failed}`,
      )
      assert.ok(world.draws(mesh), 'its row shown, every page of it resident')
    } finally {
      release()
    }
  })
})
