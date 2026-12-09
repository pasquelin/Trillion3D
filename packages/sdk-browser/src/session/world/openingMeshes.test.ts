// What a person waits for while a world reads and cuts the meshes made by code its first session
// opens on (`runtime.ts`, `worldResolution`): each mesh counted as it lands, forward only, to the
// total, then the session about to open (`runtimeParts.ts`, `closeForPlan`); nothing once a session
// reads them. Each test names the mutant that turns it red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { families } from '../host/families.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import { createWorldContents } from './contents.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { until } from '../../geometry/streaming/eventually.fixture.ts'
import { regrantedDevice, turns, worldOn } from './worldOpening.fixture.ts'

test('a resolve counts the meshes it reads as each lands, forward only over the world’s life, to their total', async () => {
  // Mutant: `resolve` counts each pass from naught — a mesh read again would step the count back.
  const scene = object.group()
  const paint = material.meshStandard()
  const meshes = [1, 2, 2].map((size) => object.mesh(geometry.box(size, 1, 1), paint))
  for (const mesh of meshes) scene.add(mesh)
  const contents = createWorldContents(scene, createWorldNotices())
  contents.changed(scene)
  const told: [number, number][] = []
  const counted = (completed: number, total: number) => void told.push([completed, total])
  await contents.resolve(undefined, counted)
  assert.deepEqual(told, [
    [0, 3],
    [1, 3],
    [2, 3],
    [3, 3],
  ])
  meshes[0].geometry = geometry.box(4, 1, 1)
  contents.stale(meshes[0])
  await contents.resolve(undefined, counted)
  await contents.resolve(undefined, counted) // reads nothing: tells nothing
  assert.deepEqual(told.slice(4), [
    [3, 4],
    [4, 4],
  ])
  contents.cuts.dispose()
})

test('a resolve that throws counts out the meshes it leaves to the next, whose landed reach its total', async () => {
  // Mutant: the meshes a throw leaves stay counted — read again, the total would count them twice
  // and the landed never reach it.
  const scene = object.group()
  const paint = material.meshStandard()
  const [first, second] = [1, 2].map((size) => object.mesh(geometry.box(size, 1, 1), paint))
  scene.add(first, second)
  const contents = createWorldContents(scene, createWorldNotices())
  contents.changed(scene)
  const read = contents.cuts.of
  let thrown = false
  contents.cuts.of = async (mesh) => {
    if (mesh === second && !thrown) throw ((thrown = true), new Error('not read'))
    return read(mesh)
  }
  const told: [number, number][] = []
  const counted = (completed: number, total: number) => void told.push([completed, total])
  await assert.rejects(contents.resolve(undefined, counted))
  await contents.resolve(undefined, counted)
  assert.deepEqual(told.at(-1), [2, 2])
  for (let at = 1; at < told.length; at++)
    assert.ok(told[at][0] >= told[at - 1][0], 'the landed never step back')
  contents.cuts.dispose()
})

test('the meshes a world reads before its first session opens are noted with their count, then the session about to open, and none once that session reads the settings', async (t) => {
  // Mutants: `worldResolution` notes nothing — the cut of the meshes made by code is said as the
  // view opening, with no count —; it notes past the settings read — a mesh added while the session
  // prepares would cover the steps the session notes.
  const notes: unknown[][] = []
  const world = worldOn(regrantedDevice().device, () => undefined, {
    noted: (phase, _message, context) =>
      void notes.push([phase, context?.completed, context?.total]),
  })
  t.after(() => world.runtime.dispose())
  let arrive = () => {}
  t.mock.method(families.session, 'load', async () => ({
    openMeasuredWorld: async (canvas: unknown, options: MeasuredWorldOptions) => {
      const session = await world.openMeasuredWorld(canvas, options)
      await new Promise<void>((done) => (arrive = done))
      return session
    },
  }))
  const paint = material.meshStandard()
  for (const size of [1, 2, 3]) world.scene.add(object.mesh(geometry.box(size, 1, 1), paint))
  await until(() => world.given.length === 1)
  assert.deepEqual(notes, [
    ['contents', 0, 3],
    ['contents', 1, 3],
    ['contents', 2, 3],
    ['contents', 3, 3],
    ['opening', undefined, undefined],
  ])
  // The session prepares on its settings read: a mesh the page adds now joins it once open.
  world.scene.add(object.mesh(geometry.box(5, 1, 1), paint))
  await turns()
  assert.equal(notes.length, 5, 'nothing noted once a session reads the settings')
  arrive()
  await until(() => world.runtime.explorer !== null)
})
