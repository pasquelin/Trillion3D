import { drawFullscreenTriangle } from '../../../../gpu/shader/fullscreenTriangle.ts'
import type { PushField } from './pushers.ts'
import { describePushUpdate, PUSH_UPDATE_BINDING, pushFieldLayoutEntries } from './pushWgsl.ts'

/**
 * THE PUSH FIELD ON THE DEVICE (`pushers.ts` steps it): the pass that writes it, a full-screen
 * triangle over the field now reading the field before, and the group the blades read it through.
 * Each layout is made once a device, each group once a field and a pairing of its textures.
 */

/** The pass's layout on `device`, made once a device. */
const updateLayouts = new WeakMap<GPUDevice, GPUBindGroupLayout>()
export function pushUpdateLayout(device: GPUDevice) {
  let layout = updateLayouts.get(device)
  if (!layout)
    updateLayouts.set(
      device,
      (layout = device.createBindGroupLayout({
        label: 'Trillion3D grass push update',
        entries: describePushUpdate().entries,
      })),
    )
  return layout
}

/** The blades' layout of the field's group on `device` (`pushFieldBindings(group, 0)`, seen by the
 *  vertex stage), made once a device. */
const readLayouts = new WeakMap<GPUDevice, GPUBindGroupLayout>()
export function pushReadLayout(device: GPUDevice) {
  let layout = readLayouts.get(device)
  if (!layout)
    readLayouts.set(
      device,
      (layout = device.createBindGroupLayout({
        label: 'Trillion3D grass push field',
        entries: pushFieldLayoutEntries(0),
      })),
    )
  return layout
}

/** The pass of the frame, where `stepPushField` said it draws: the field now written from the field
 *  before by `pipeline` (`describePushUpdate`, on `pushUpdateLayout`). Nothing while the pipeline
 *  is not compiled: the field then reads as the frame before left it. */
export function encodePushField(
  field: PushField,
  encoder: GPUCommandEncoder,
  pipeline: GPURenderPipeline | undefined,
) {
  if (!field.drawn || !pipeline) return
  const { device, now, then } = field
  const layout = pushUpdateLayout(device)
  if (field.updateLayout !== layout) {
    field.updateLayout = layout
    field.updateGroups.fill(null)
  }
  const group = (field.updateGroups[then] ??= device.createBindGroup({
    label: 'Trillion3D grass push update',
    layout,
    entries: [
      { binding: PUSH_UPDATE_BINDING.update, resource: { buffer: field.updateBuffer } },
      { binding: PUSH_UPDATE_BINDING.before, resource: field.views[then] },
    ],
  }))
  drawFullscreenTriangle(encoder, field.passes[now], pipeline, group)
}

/** The group the blades read the field through (`pushFieldBindings`, `pushReadLayout`): the field
 *  now and the one the frame's motion reads; four made at most, each once. */
export function pushReadGroup(field: PushField) {
  const { device, now, then } = field
  const layout = pushReadLayout(device)
  if (field.readLayout !== layout) {
    field.readLayout = layout
    field.readGroups.fill(null)
  }
  return (field.readGroups[now * 2 + then] ??= device.createBindGroup({
    label: 'Trillion3D grass push field',
    layout,
    entries: [
      { binding: 0, resource: { buffer: field.viewBuffer } },
      { binding: 1, resource: field.views[now] },
      { binding: 2, resource: field.views[then] },
    ],
  }))
}
