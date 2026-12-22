/** A render pass a mark of the blended layers encoded: its descriptor as it stood, the viewport and the programs it set, the offsets of its
 *  indirect draws and the ranks of the groups it set. */
interface RecordedPass {
  descriptor: GPURenderPassDescriptor
  viewport?: number[]
  programs: unknown[]
  draws: number[]
  groups: number[]
}

/** An encoder that records the render passes it is asked into `passes`. */
export function recordedPasses() {
  const passes: RecordedPass[] = []
  const encoder = {
    beginRenderPass(descriptor: GPURenderPassDescriptor) {
      const pass: RecordedPass = {
        descriptor: { ...descriptor },
        programs: [],
        draws: [],
        groups: [],
      }
      passes.push(pass)
      return {
        setViewport: (...viewport: number[]) => void (pass.viewport = viewport),
        setBindGroup: (index: number) => void pass.groups.push(index),
        setPipeline: (program: unknown) => void pass.programs.push(program),
        drawIndirect: (_: unknown, offset: number) => void pass.draws.push(offset),
        end() {},
      }
    },
  } as unknown as GPUCommandEncoder
  return { passes, encoder }
}
