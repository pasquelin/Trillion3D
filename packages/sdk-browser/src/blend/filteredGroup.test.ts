// The display-filtered group of a device that binds the sorting's ten storage buffers and WebGPU's sixteen sampled textures, whose
// programs read their object's shadow and sort through the read's fold (`grantsOit`): bound in place of the shared group (no seventeenth
// texture for the rectangles' pictures, `blendGroupLayouts`), it is made on the layout the pipelines of those programs hold — the
// object shadow's read and the sorting's verdict both —, never on one the device would refuse at the draw of a display-filtered layer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { blendLayoutsFor } from './groupLayouts.ts'
import { grantsRectPictures } from '../gpu/core/rectPictures.ts'
import { blendGroupsOf } from './identity.ts'
import { oitProgramsWanted } from './oit/oitResources.ts'
import { sharedBlendGroup } from './draw.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'

/** The kit's device binding the collect's ten storage buffers a fragment stage, and WebGPU's sixteen sampled textures. */
const SIXTEEN = { ...BACKEND, limits: { ...BACKEND.limits, maxStorageBuffersPerShaderStage: 10 } }

test('a sixteen-texture device that sorts through the object shadow’s fold binds the display-filtered group on the pipelines’ own layout', () => {
  installGpuGlobals()
  const { device } = fakeDevice(SIXTEEN)
  assert.equal(oitProgramsWanted(true, device, true), true, 'it sorts through the fold')
  assert.equal(grantsRectPictures(device), false, 'no seventeenth texture: filtered apart')
  const own = blendLayoutsFor(device, true, true)
  const rt = {
    gpu: {},
    blendState: { viewGroups: new Map() },
    vis: { blendPipelines: { world: { exclusion: false, objectShadow: true, oit: true } } },
  } as unknown as WebgpuPagesRuntime
  // The entries every item shares (`blendEntries`), one a binding of the full layout: the group is read for its layout alone.
  const full = (own.full as unknown as { entries: GPUBindGroupLayoutEntry[] }).entries
  blendGroupsOf(rt).identity.entries[0] = full.map(({ binding }) => ({
    binding,
    resource: {} as GPUBindingResource,
  }))
  const made: GPUBindGroupLayout[] = []
  const create = device.createBindGroup.bind(device)
  device.createBindGroup = (descriptor) => (made.push(descriptor.layout), create(descriptor))
  sharedBlendGroup(rt, device, true)
  assert.equal(made.length, 1, 'one group made')
  assert.equal(
    made[0],
    own.filtered,
    'on the filtered layout of the programs that sort and read the shadow',
  )
})
