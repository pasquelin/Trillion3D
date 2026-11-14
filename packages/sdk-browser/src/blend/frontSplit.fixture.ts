/** A device's limit, raised or lowered after the fact: when the engine reads it. */
export function setLimit(device: GPUDevice, bytes: number) {
  const limits = device.limits as { maxColorAttachmentBytesPerSample: number }
  limits.maxColorAttachmentBytesPerSample = bytes
}
