/** A render pass a mark of the blended layers encoded: its descriptor as it stood, the offsets of its indirect draws and the ranks of the
 *  groups it set. */
export interface RecordedPass {
  descriptor: GPURenderPassDescriptor
  draws: number[]
  groups: number[]
}

/** An encoder that records the render passes it is asked into `passes`. */
export function recordedPasses() {
  const passes: RecordedPass[] = []
  const encoder = {
    beginRenderPass(descriptor: GPURenderPassDescriptor) {
      const pass: RecordedPass = { descriptor: { ...descriptor }, draws: [], groups: [] }
      passes.push(pass)
      return {
        setViewport() {},
        setBindGroup: (index: number) => void pass.groups.push(index),
        setPipeline() {},
        drawIndirect: (_: unknown, offset: number) => void pass.draws.push(offset),
        end() {},
      }
    },
  } as unknown as GPUCommandEncoder
  return { passes, encoder }
}
