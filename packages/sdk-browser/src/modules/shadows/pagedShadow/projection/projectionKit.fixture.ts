// The shadow projection on the kit's device, as the projection proofs encode it: one device of a
// 2²⁷-byte binding, its shadow resources, the frame's inputs as views nothing reads, and the view
// uniform the passes upload.
import { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createPagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import {
  encodeOpaqueShadowProjection,
  writePagedShadowProjectionFrame,
  type PagedShadowProjectionFrame,
  type PagedShadowProjectionLight,
  type PagedShadowProjectionTarget,
} from './projectionPass.ts'
import { fakeHizDepth } from '../../../../lighting/shadows/pagedShadow/hizDepth.fixture.ts'
import { camera } from './projectionScene.fixture.ts'

type Frame = PagedShadowProjectionFrame

/** The camera the proofs look through: at the origin, a perspective of near 0.1. */
const PROOF_CAMERA: Frame['camera'] = camera

/** The kit's device and its shadow resources; `project` encodes the projection of `lights` on its
 *  one encoder, the frame `PROOF_CAMERA`'s, frame 1, 64 × 32, unless `frame` says otherwise; the
 *  view uniform the last projection uploaded (`upload`); `also` the target's own. */
export function projectionKit() {
  const fake = fakeDevice({ limits: { maxStorageBufferBindingSize: 1 << 27 } })
  const res = createPagedShadowResources(fake.device, {
    coverMode: 'suns',
    fullMapCapacity: 63,
    poolPages: 256,
  })
  const view = {} as GPUTextureView
  const buffer = () =>
    fake.device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM })
  const source = {
    depth: view,
    normalRough: view,
    flags: view,
    subsurface: view,
    lobes: view,
    deferredView: buffer(),
    directLights: buffer(),
    tileLights: buffer(),
    gridCells: 64,
  }
  const target = { suns: view, locals: view, localFormat: 'rg32uint' as const, lightGrid: buffer() }
  const encoder = fake.device.createCommandEncoder()
  const project = (
    lights: PagedShadowProjectionLight[],
    frame: Partial<Frame> = {},
    also: Partial<PagedShadowProjectionTarget> = {},
  ) => {
    const context: Frame = {
      device: fake.device,
      gate: { resourcesChanged() {} },
      hizDepth: fakeHizDepth,
      ...{ width: 64, height: 32, camera: PROOF_CAMERA, frameIndex: 1, integrates: true },
      ...frame,
      lights,
    }
    writePagedShadowProjectionFrame(res, context)
    const steps = new ComputeRun().begin(encoder)
    encodeOpaqueShadowProjection(steps, res, context, source, { ...target, ...also })
    steps.end()
  }
  const upload = () => fake.writes.findLast((w) => w.buffer.label === 'pagedShadow.projection.view')
  return { ...fake, res, encoder, project, upload }
}
