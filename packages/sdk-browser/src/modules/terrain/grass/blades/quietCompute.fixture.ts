// The device's part made silent for an allocation measure of a compute stage (`seedAlloc.test.ts`,
// `shadowFrameAlloc.test.ts`): the measure is the stage's, not the fake device's records.

/** An encoder whose compute passes record nothing, `device`'s buffer writes silenced with it: the
 *  queue's writes and the passes' commands are the device's to record. */
export function quietCompute(device: GPUDevice) {
  device.queue.writeBuffer = () => {}
  const quiet = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    end() {},
  }
  return {
    clearBuffer() {},
    beginComputePass: () => quiet,
  } as unknown as GPUCommandEncoder
}
