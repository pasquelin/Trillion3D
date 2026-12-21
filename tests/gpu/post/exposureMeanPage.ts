// The page of `exposure-mean.chrome.ts`: the exposure's update (`ADAPT_WGSL`) run once in the
// browser's WebGPU over a uniform, a histogram and the curves' tables the proof hands it, its three
// `vec4f` read back.

/** What the proof hands the page: the program's text and its four bindings' words. */
export type AdaptRun = {
  code: string
  uniform: number[]
  histogram: number[]
  curve: number[]
}

export async function run({ code, uniform, histogram, curve }: AdaptRun) {
  const adapter = await navigator.gpu.requestAdapter()
  if (!adapter) throw new Error('no WebGPU adapter')
  const device = await adapter.requestDevice()
  const errors: string[] = []
  device.addEventListener('uncapturederror', (event) => errors.push(event.error.message))
  try {
    const module = device.createShaderModule({ code })
    for (const message of (await module.getCompilationInfo()).messages)
      if (message.type === 'error') errors.push(message.message)
    // A program the compiler refused fails the pipeline: its messages, read above, go with it.
    const pipeline = await device
      .createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'adapt' } })
      .catch((error: unknown) => {
        const said = errors.length ? `: ${errors.join('; ')}` : ''
        throw new Error(`the exposure's program made no pipeline${said}`, { cause: error })
      })
    const holding = (data: ArrayBufferView<ArrayBuffer>, usage: GPUBufferUsageFlags) => {
      const buffer = device.createBuffer({
        size: data.byteLength,
        usage: usage | GPUBufferUsage.COPY_DST,
      })
      device.queue.writeBuffer(buffer, 0, data)
      return buffer
    }
    const exposure = device.createBuffer({
      size: 48,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    })
    const buffers = [
      holding(Float32Array.from(uniform), GPUBufferUsage.UNIFORM),
      holding(Uint32Array.from(histogram), GPUBufferUsage.STORAGE),
      exposure,
      holding(Float32Array.from(curve), GPUBufferUsage.UNIFORM),
    ]
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
    })
    const read = device.createBuffer({
      size: 48,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    })
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(1)
    pass.end()
    encoder.copyBufferToBuffer(exposure, 0, read, 0, 48)
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const values = Array.from(new Float32Array(read.getMappedRange().slice(0)))
    read.unmap()
    const gpu = `${adapter.info.vendor} ${adapter.info.architecture}`
    return { values, errors, gpu }
  } finally {
    device.destroy()
  }
}
