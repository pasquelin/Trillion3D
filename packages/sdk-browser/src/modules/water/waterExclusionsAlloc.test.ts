// The water's exclusion volumes gathered at each image make nothing (`waterExclusionVolumes`): a water
// item whose world holds no volume adds none, with no list nor iterator made, where each item made an
// empty list and its iterator at each image. The groups of the variant that cuts the water by them are
// one record the scene's groups hold, written in place (`waterExclusionsOf`), where each image made one.
// Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { waterExclusionsOf, waterExclusionVolumes } from './waterExclusions.ts'
import { waterTargetsOf } from './waterTargets.ts'
import { waterSceneGroups } from './passes/waterSceneGroups.ts'

installGpuGlobals()

/** A session whose plan holds `count` water items, each of a node whose world holds no exclusion volume. */
function sessionOf(count: number) {
  const items = Array.from({ length: count }, () => ({ drawSource: { node: new Object3D() } }))
  return {
    context: {},
    run: { frame: 0 },
    blendState: {
      waterItems: items,
      waterRanks: items.map((_, rank) => rank),
      planPass: 1,
      waterTargets: undefined,
      waterTable: undefined,
    },
  } as unknown as WebgpuPagesRuntime
}

test('the exclusion volumes gathered at each image make nothing for water items whose world holds none', () => {
  const rt = sessionOf(4)
  const first = waterExclusionVolumes(rt)
  assert.equal(first.volumes.size, 0)
  const bytes = grown(() => {
    // Each run an image of its own: the volumes gathered again.
    rt.run.frame++
    waterExclusionVolumes(rt)
  })
  assert.equal(waterExclusionVolumes(rt), first, 'the one gathered record')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})

test('the groups of the variant that cuts the water are one record the groups of the scene hold, written in place', () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const rt = sessionOf(1)
  Object.assign(rt, {
    gpu: {
      targetSize: [32, 32],
      depthTexture: device.createTexture({
        size: [32, 32],
        format: 'depth32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      }),
    },
  })
  const targets = waterTargetsOf(rt, device)
  const view = targets.views.sceneColor
  const scene = waterSceneGroups(device, targets, view, targets.views.waterDepth, false, 1)
  const first = waterExclusionsOf(rt, device, targets, scene)
  const { table, shade } = first
  assert.ok(table && shade, 'the table alone and the shading')
  for (let image = 0; image < 3; image++) {
    rt.run.frame++
    const again = waterExclusionsOf(rt, device, targets, scene)
    assert.equal(again, first, 'the same record')
    assert.ok(again.table === table && again.shade === shade, 'the same groups')
  }
})
