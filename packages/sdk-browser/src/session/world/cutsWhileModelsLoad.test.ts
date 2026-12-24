// A world cuts the meshes its page made at once (#1677): no cut reads the device, nor waits for the
// models its first opening waits for (`worldReady`), so its meshes are cut while a model loads over
// the network. The opening still waits for the model: one session opens on all of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { until } from '../../geometry/streaming/eventually.fixture.ts'
import { regrantedDevice, turns, worldOn } from './worldOpening.fixture.ts'
import { families } from '../host/families.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import './sessionCode.fixture.ts'

test('the meshes a world made are cut while a model it asked loads; its session opens once the model is in', async (t) => {
  const model = createDeferred<void>()
  let loading: Promise<void> | undefined = model.promise
  const notes: unknown[][] = []
  const world = worldOn(regrantedDevice().device, () => loading, {
    noted: (phase, _message, context) => void notes.push([phase, context?.completed]),
  })
  t.after(() => world.runtime.dispose())
  t.mock.method(families.session, 'load', async () => ({
    openMeasuredWorld: world.openMeasuredWorld,
  }))
  const paint = material.meshStandard()
  for (const size of [1, 2, 3]) world.scene.add(object.mesh(geometry.box(size, 1, 1), paint))
  // The first mesh cut lands while the model loads; it asks the opening, which waits for the model.
  await until(() => notes.some(([phase, completed]) => phase === 'contents' && completed === 1))
  await turns()
  assert.equal(world.given.length, 0, 'no session opens while the model loads')
  loading = undefined
  model.resolve()
  await until(() => world.given.length === 1)
})
