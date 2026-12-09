// The small stand-ins a test builds without the whole fake device (`fakeDevice.ts`): an encoder
// that records nothing, a device that lists the buffers it makes, the pipelines an encoder's
// passes set, and a buffer a kernel lists into and an indirect dispatch reads.

/** A pass whose every command is dropped: one for every pass begun, made once. */
const IDLE_PASS = {
  setPipeline() {},
  setBindGroup() {},
  setViewport() {},
  setScissorRect() {},
  setVertexBuffer() {},
  setIndexBuffer() {},
  dispatchWorkgroups() {},
  dispatchWorkgroupsIndirect() {},
  draw() {},
  drawIndirect() {},
  drawIndexedIndirect() {},
  end() {},
}

/** An encoder whose passes, copies and clears record nothing and make nothing — what an allocation
 *  test measures through, so it counts the engine's code alone —; `device` given, its queue's
 *  writes are dropped too. */
export function idleEncoder(device?: GPUDevice) {
  if (device) device.queue.writeBuffer = () => {}
  return {
    beginComputePass: () => IDLE_PASS,
    beginRenderPass: () => IDLE_PASS,
    clearBuffer() {},
    copyBufferToBuffer() {},
    copyTextureToTexture() {},
  } as unknown as GPUCommandEncoder
}

/** A buffer `madeBuffers`' device made: its size, and whether it was destroyed. */
type MadeBuffer = { size: number; destroyed: boolean; destroy(): void }

/** A device that lists the buffers it makes (`made`), in order, each its size and whether it was
 *  destroyed; its queue's writes go to `writeBuffer`, it has none without. */
export function madeBuffers(
  writeBuffer?: (buffer: GPUBuffer, offset: number, data: Uint32Array) => void,
) {
  const made: MadeBuffer[] = []
  const device = {
    createBuffer: ({ size }: GPUBufferDescriptor) => {
      const buffer: MadeBuffer = {
        size,
        destroyed: false,
        destroy() {
          buffer.destroyed = true
        },
      }
      made.push(buffer)
      return buffer
    },
    queue: { writeBuffer },
  } as unknown as GPUDevice
  return { device, made }
}

/** A compute pipeline as the fake device makes it: its entry point and its constants. */
type MadePipeline = { entryPoint: string; constants?: Record<string, number> }

/** The compute pipelines `encoder`'s passes set from now on, in order, as its device made them. */
export function pipelinesSetIn<Made = MadePipeline>(encoder: GPUCommandEncoder) {
  const seen: Made[] = []
  const begin = encoder.beginComputePass.bind(encoder)
  encoder.beginComputePass = (descriptor) => {
    const pass = begin(descriptor)
    const set = pass.setPipeline.bind(pass)
    pass.setPipeline = (pipeline) => {
      seen.push(pipeline as unknown as Made)
      set(pipeline)
    }
    return pass
  }
  return seen
}

/** A buffer of 256 bytes on `device`, labelled `label` where given, that a kernel writes and an
 *  indirect dispatch reads (`STORAGE | INDIRECT`): what a test binds where a kernel's lists or
 *  dispatch arguments go. */
export const storageIndirect = (device: GPUDevice, label?: string) =>
  device.createBuffer({
    ...(label !== undefined && { label }),
    size: 256,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
  })
