import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { drawFullscreenTriangle } from '../../../../gpu/shader/fullscreenTriangle.ts'
import type { PushField } from './pushers.ts'
import { describePushUpdate, PUSH_UPDATE_BINDING, pushFieldLayoutEntries } from './pushWgsl.ts'

/**
 * THE PUSH FIELD ON THE DEVICE (`pushers.ts` steps it): the pass that writes it, a full-screen
 * triangle over the field now reading the field before, and the group the blades read it through.
 * Each layout is made once a device, each group once a field and a pairing of its textures.
 */

/** The pass's layout on `device`, made once a device. */
export const pushUpdateLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D grass push update',
    entries: describePushUpdate().entries,
  }),
)

/** The blades' layout of the field's group on `device` (`pushFieldBindings`, seen by the vertex
 *  stage), made once a device. */
export const pushReadLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D grass push field',
    entries: pushFieldLayoutEntries(),
  }),
)

/** The pass of the frame, where `stepPushField` said it draws: the field now written from the field
 *  before by `pipeline` (`describePushUpdate`, on `pushUpdateLayout`). A frame whose pipeline is
 *  not compiled told `stepPushField` so (`ready`), which then draws nothing and turns nothing: the
 *  field reads as the frame before left it. */
export function encodePushField(
  field: PushField,
  encoder: GPUCommandEncoder,
  pipeline: GPURenderPipeline | undefined,
) {
  if (!field.drawn || !pipeline) return
  const { device, now, then } = field
  const group = (field.updateGroups[then] ??= device.createBindGroup({
    label: 'Trillion3D grass push update',
    layout: pushUpdateLayout(device),
    entries: [
      { binding: PUSH_UPDATE_BINDING.update, resource: { buffer: field.update.buffer } },
      { binding: PUSH_UPDATE_BINDING.before, resource: field.views[then] },
    ],
  }))
  drawFullscreenTriangle(encoder, field.passes[now], pipeline, group)
}

/** The group the blades read the field through (`pushFieldBindings`, `pushReadLayout`): the field
 *  now and the one the frame's motion reads; four made at most, each once. */
export function pushReadGroup(field: PushField) {
  const { device, now, then } = field
  return (field.readGroups[now * 2 + then] ??= device.createBindGroup({
    label: 'Trillion3D grass push field',
    layout: pushReadLayout(device),
    entries: [
      { binding: 0, resource: { buffer: field.view.buffer } },
      { binding: 1, resource: field.views[now] },
      { binding: 2, resource: field.views[then] },
    ],
  }))
}
