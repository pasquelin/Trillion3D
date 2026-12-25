// The work watch of the cost proof (`passWork.ts`), on WebGPU globals of its own, with no GPU: a
// step of a run of compute passes (`ComputeRun`) is counted under its own label, whether the run
// merged it into the pass an earlier step opened (an image no timer samples) or opened it a pass of
// its own (a sampled image) — so a kind of work is one key whatever the timing of the image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { watchWork } from './passWork.ts'
import { ComputeRun } from '../../../packages/sdk-browser/src/gpu/core/lazyComputePass.ts'

class FakeComputePass {
  setPipeline() {}
  dispatchWorkgroups() {}
  dispatchWorkgroupsIndirect() {}
  end() {}
}
class FakeRenderPass {
  setPipeline() {}
  draw() {}
  drawIndexed() {}
  drawIndirect() {}
  drawIndexedIndirect() {}
}
class FakeEncoder {
  beginComputePass(_descriptor?: GPUComputePassDescriptor) {
    return new FakeComputePass()
  }
  beginRenderPass(_descriptor?: GPURenderPassDescriptor) {
    return new FakeRenderPass()
  }
}
class FakeDevice {
  queue = { onSubmittedWorkDone: async () => {} }
  createBuffer(descriptor: GPUBufferDescriptor) {
    return descriptor
  }
  createComputePipeline(descriptor: GPUComputePipelineDescriptor) {
    return { label: descriptor.label }
  }
  createComputePipelineAsync(descriptor: GPUComputePipelineDescriptor) {
    return Promise.resolve({ label: descriptor.label })
  }
}

/** The WebGPU globals the watch wraps, made fakes for `body`, and given back after. */
async function withFakeGlobals(body: () => Promise<void>) {
  const globals = globalThis as Record<string, unknown>
  const fakes: Record<string, unknown> = {
    GPUDevice: FakeDevice,
    GPUCommandEncoder: FakeEncoder,
    GPUComputePassEncoder: FakeComputePass,
    GPURenderPassEncoder: FakeRenderPass,
    GPUBufferUsage: { INDIRECT: 0x100, COPY_SRC: 0x4 },
  }
  const kept = Object.fromEntries(Object.keys(fakes).map((name) => [name, globals[name]]))
  Object.assign(globals, fakes)
  try {
    await body()
  } finally {
    for (const [name, value] of Object.entries(kept))
      if (value === undefined) delete globals[name]
      else globals[name] = value
  }
}

/** A program made on `device` under `label`, its entry point `entry`. */
const program = (device: FakeDevice, label: string, entry: string) =>
  device.createComputePipeline({
    label,
    layout: 'auto',
    compute: { module: { label: '' } as GPUShaderModule, entryPoint: entry },
  }) as unknown as GPUComputePipeline

// Mutant: the hook on `ComputeRun.prototype.pass` taken out of `watchWork` — red: the second step
// is counted under the first's label.
test('a step a run of compute passes merged into an earlier pass is counted under its own label', async () => {
  await withFakeGlobals(async () => {
    const watch = watchWork()
    try {
      const device = new FakeDevice()
      const first = program(device, '', 'first'),
        second = program(device, '', 'second')
      watch.begin()
      // No timer samples the encoder: the run keeps one pass for both steps.
      const run = new ComputeRun().begin(new FakeEncoder() as unknown as GPUCommandEncoder)
      const a = run.pass({ label: 'step A' })
      a.setPipeline(first)
      a.dispatchWorkgroups(2)
      const b = run.pass({ label: 'step B' })
      assert.equal(b, a, 'the run merged the second step into the first pass')
      b.setPipeline(second)
      b.dispatchWorkgroups(3)
      run.end()
      const works = await watch.end(device as unknown as GPUDevice)
      const seen = works.map(({ pass, program, size }) => `${pass} | ${program}: ${size}`).sort()
      assert.deepEqual(seen, ['step A | first: 2', 'step B | second: 3'])
    } finally {
      watch.restore()
    }
  })
})
