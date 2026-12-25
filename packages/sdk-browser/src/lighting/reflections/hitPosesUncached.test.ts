// A hit on a merged HLOD cell moves by its root's poses whether or not the surface atlas can be read (#1768): the table that says
// that root was written of the cache alone, so a session without one took a cell that moves for still and its probes kept their light.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { STAND_IN_OBJECT } from '../distanceField/layout.ts'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import { surfaceHitImprintsWgsl } from '../surfaceAtlas/hitWgsl.ts'
import { createHitImprints } from './hitImprints.ts'
import { REFLECTION_HIT_BINDINGS } from './trace/traceBindings.ts'

installGpuGlobals()

test('with no atlas to read, a stand-in still names the root it stands for, and no placement', () => {
  const { device } = fakeDevice()
  const written = new Map<GPUBuffer, Uint32Array>()
  let writes = 0
  device.queue.writeBuffer = ((buffer: GPUBuffer, _: number, words: Uint32Array) => {
    writes++
    written.set(buffer, words.slice())
  }) as unknown as GPUQueue['writeBuffer']
  const roots = [{}, {}, {}, { standIn: 0, standsFor: 2 }, { standIn: 1, standsFor: 1 }]
  const rtOf = (list: object[]) =>
    ({
      layout: { selectionRoots: list as unknown as TrackedRoot[], ranksEpoch: 0 },
      views: {},
    }) as unknown as WebgpuPagesRuntime
  const hits = createHitImprints(device)
  const read = (
    entry: 'scHitPose' | 'scHitPlacement',
    instance: number,
    list = roots as object[],
  ) => {
    const { instances } = hits.resources(rtOf(list), WORD_LIGHT_FORMAT)
    const run = shaderRun<Record<typeof entry, (instance: number) => number>>(
      wgslModule(surfaceHitImprintsWgsl(REFLECTION_HIT_BINDINGS, WORD_LIGHT_FORMAT)),
      [entry],
      { hitInstances: [...(written.get(instances) ?? [0, 0, 0, 0])] },
    )
    return run[entry](instance) >>> 0
  }
  assert.equal(read('scHitPose', STAND_IN_OBJECT + 0), 2)
  assert.equal(read('scHitPose', STAND_IN_OBJECT + 1), 1)
  assert.equal(read('scHitPlacement', STAND_IN_OBJECT + 0), 0xffffffff)
  assert.equal(read('scHitPlacement', 1), 0xffffffff)
  assert.equal(writes, 1, 'written once while the roots stand')
  assert.equal(read('scHitPose', STAND_IN_OBJECT + 0, [{}, { standIn: 0, standsFor: 0 }]), 0)
  hits.dispose()
})
