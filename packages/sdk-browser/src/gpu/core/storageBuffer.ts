/** A storage buffer of `bytes` bytes, written from the CPU, never smaller than 16 bytes: a list of
 *  nothing still binds as a buffer the shader may name. `also` adds usage flags to its own
 *  (`INDIRECT` for arguments, `COPY_SRC` for one read back). */
export const storageBuffer = (device: GPUDevice, label: string, bytes: number, also = 0) =>
  device.createBuffer({
    label,
    size: Math.max(16, bytes),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | also,
  })

/** A storage buffer (`storageBuffer`) holding `data`, written at once. */
export function writtenStorage(device: GPUDevice, label: string, data: BufferSource) {
  const buffer = storageBuffer(device, label, data.byteLength)
  device.queue.writeBuffer(buffer, 0, data)
  return buffer
}
