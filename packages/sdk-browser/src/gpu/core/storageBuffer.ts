/** What a buffer asked for `bytes` bytes weighs (`bindableBuffer`). */
export const bindableBytes = (bytes: number) => Math.max(16, bytes)

/** A buffer of `bytes` bytes for `usage`, never smaller than 16 bytes: a list of nothing still
 *  binds as a buffer the shader may name. */
export const bindableBuffer = (
  device: Pick<GPUDevice, 'createBuffer'>,
  label: string,
  bytes: number,
  usage: GPUBufferUsageFlags,
) => device.createBuffer({ label, size: bindableBytes(bytes), usage })

/** A storage buffer (`bindableBuffer`), written from the CPU. `also` adds usage flags to its own
 *  (`INDIRECT` for arguments, `COPY_SRC` for one read back). */
export const storageBuffer = (
  device: Pick<GPUDevice, 'createBuffer'>,
  label: string,
  bytes: number,
  also = 0,
) => bindableBuffer(device, label, bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | also)

/** A storage buffer (`storageBuffer`) holding `data`, written at once. */
export function writtenStorage(device: GPUDevice, label: string, data: BufferSource) {
  const buffer = storageBuffer(device, label, data.byteLength)
  device.queue.writeBuffer(buffer, 0, data)
  return buffer
}
