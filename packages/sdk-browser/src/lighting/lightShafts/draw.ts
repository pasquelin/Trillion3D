import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import type { Size } from '../../modules/sky/read/engine.ts'

/** The slot of a draw's uniform in the buffer the targets hold (`LightShaftTargets.slot`). */
interface LightShaftSlot {
  readonly slot: number
  readonly buffer: GPUBuffer
  readonly offset: number
}

/** One binding of a draw's group besides its uniform. */
export interface LightShaftBinding {
  readonly binding: number
  readonly resource: GPUBindingResource
}

/** A group kept for a slot, and what it was made over. */
interface KeptGroup {
  readonly layout: GPUBindGroupLayout
  readonly buffer: GPUBuffer
  readonly names: unknown[]
  readonly group: GPUBindGroup
}

/** The groups a slot keeps: a filtered chain's history and the blur after it name its two images in
 *  turn, an image each (`temporalHistory.ts`). */
const WAYS = 2

/** The bind groups of the draws, kept by slot while the layout, the uniform and the resources they
 *  name stand: the last `WAYS` a slot was asked, the latest first. */
function createGroupCache(device: GPUDevice) {
  const held: KeptGroup[][] = []
  /** Whether `kept` was made over `layout`, `buffer` and `bindings`' resources, in their order. */
  const names = (
    kept: KeptGroup,
    layout: GPUBindGroupLayout,
    buffer: GPUBuffer,
    bindings: readonly LightShaftBinding[],
  ) => {
    if (kept.layout !== layout || kept.buffer !== buffer) return false
    if (kept.names.length !== bindings.length) return false
    for (let at = 0; at < bindings.length; at++)
      if (kept.names[at] !== bindings[at].resource) return false
    return true
  }
  /** The group of `slot` for `layout`, naming the uniform of `bytes` bytes and `bindings`: a kept
   *  one where it names the same, allocation-free. */
  return (
    slot: LightShaftSlot,
    layout: GPUBindGroupLayout,
    bytes: number,
    bindings: readonly LightShaftBinding[],
  ) => {
    const ways = (held[slot.slot] ??= [])
    for (let way = 0; way < ways.length; way++) {
      const kept = ways[way]
      if (!names(kept, layout, slot.buffer, bindings)) continue
      ways[way] = ways[0]
      ways[0] = kept
      return kept.group
    }
    const group = device.createBindGroup({
      label: 'Trillion3D light shafts',
      layout,
      entries: [
        { binding: 0, resource: { buffer: slot.buffer, offset: slot.offset, size: bytes } },
        ...bindings,
      ],
    })
    // The latest first, the oldest let go past `WAYS`.
    if (ways.length) ways[Math.min(ways.length, WAYS - 1)] = ways[0]
    ways[0] = { layout, buffer: slot.buffer, names: bindings.map((b) => b.resource), group }
    return group
  }
}

/**
 * The draws of the light shafts: a full-screen triangle over the first `written` pixels of one
 * colour target, its one group bound at 0, the target cleared to white or loaded. The descriptor
 * every pass begins with is rewritten in place, and the groups of a slot are kept while the layout,
 * the buffer and the resources they name are the same ones (the chains of a still scene bind the
 * same images every image, a history's two in turn: two groups a slot), so that an image allocates
 * no group it did not allocate before.
 */
export function createLightShaftDraw(device: GPUDevice) {
  const attachment = {
    loadOp: 'clear',
    storeOp: 'store',
    clearValue: { r: 1, g: 1, b: 1, a: 1 },
  } as GPURenderPassColorAttachment
  const descriptor: GPURenderPassDescriptor = {
    label: 'Trillion3D light shafts',
    colorAttachments: [attachment],
  }
  const groupOf = createGroupCache(device)
  return {
    groupOf,
    /** Draws `pipeline` with `group` over the first `written` pixels of `target`. */
    draw(
      encoder: GPUCommandEncoder,
      pipeline: GPURenderPipeline | undefined,
      group: GPUBindGroup,
      target: GPUTextureView,
      written: Size,
      load: boolean,
    ) {
      attachment.view = target
      attachment.loadOp = load ? 'load' : 'clear'
      drawFullscreenTriangle(encoder, descriptor, pipeline, group, written.width, written.height)
    },
  }
}

export type LightShaftDraw = ReturnType<typeof createLightShaftDraw>
