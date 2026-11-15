// What each pass encodes, read from the calls the engine makes: workgroups and invocations of its
// dispatches, vertices of its draws, the bytes its attachments write, the bytes of the buffers and
// textures it binds (the most it can read). Facts of the encoding, not guesses of the GPU: the
// floors the report sets against a pass's time start from them.

import { hookAfter, onMade, type Proto } from '../page/hook.ts'
import { describeTexture, describeView, textures, views, workgroupSize } from './passSizes.ts'

/** What one pass encoded. `calls`: direct dispatches and draws of some size. `indirect`: indirect
 *  ones, and render bundles executed, whose size only the GPU knows — the bench reads no bundle's
 *  draws, and the engine's draw only counts the GPU writes (`RenderBundles`): like an indirect
 *  call, a bundle may draw nothing. `unsized`: encodings whose size is not known at all —
 *  those, a render bundle, a workgroup size or a texture format the bench cannot read — so the
 *  floors of the pass are lower bounds only. `boundBytes`: every distinct buffer and texture it bound,
 *  whole — an upper bound of what it reads. `attachBytes`: its attachments' pixels it stores.
 *  `programs`: the distinct pipelines it set — more than one in a compute pass, its time and its
 *  bytes are several programs' together: the steps of a run (`ComputeRun`), timed as one pass under
 *  its first step's label, or a module's kernels. */
export type PassWork = {
  calls: number
  indirect: number
  batches: number
  unsized: number
  groups: number
  invocations: number
  vertices: number
  attachBytes: number
  boundBytes: number
  programs: number
}
export const emptyWork = (): PassWork => ({
  calls: 0,
  indirect: 0,
  batches: 0,
  unsized: 0,
  groups: 0,
  invocations: 0,
  vertices: 0,
  attachBytes: 0,
  boundBytes: 0,
  programs: 0,
})

const bound = new WeakMap<object, Map<object, number>>()
const codes = new WeakMap<object, string>()
const sizes = new WeakMap<object, number>()
/** The pipeline a compute pass last set, and what it bound and set, so a binding and a program
 *  count once. */
const passes = new WeakMap<object, { size: number; seen: Set<object> }>()

/** Hooks the creation and encoding calls of `g` (the WebGPU globals) so `lookup(pass)` — the
 *  record of a pass the timer follows — fills with what the pass encodes. */
export function installWorkHooks(
  g: Record<string, { prototype: Proto }>,
  lookup: (pass: object) => PassWork | undefined,
) {
  const device = g.GPUDevice.prototype
  hookAfter(device, 'createTexture', (_s, [d], made) =>
    textures.set(made as object, describeTexture(d as GPUTextureDescriptor)),
  )
  hookAfter(g.GPUTexture.prototype, 'createView', (self, [d], made) => {
    const texture = textures.get(self)
    if (texture)
      views.set(made as object, describeView(self, texture, d as GPUTextureViewDescriptor))
  })
  hookAfter(device, 'createShaderModule', (_s, [d], made) =>
    codes.set(made as object, (d as GPUShaderModuleDescriptor).code),
  )
  const pipeline = (_s: object, [d]: never[], made: unknown) => {
    const { module, entryPoint, constants } = (d as GPUComputePipelineDescriptor).compute
    const size = workgroupSize(codes.get(module) ?? '', entryPoint, constants)
    onMade(made, (p) => sizes.set(p, size))
  }
  hookAfter(device, 'createComputePipeline', pipeline)
  hookAfter(device, 'createComputePipelineAsync', pipeline)
  hookAfter(device, 'createBindGroup', (_s, [d], made) => {
    const resources = new Map<object, number>()
    for (const { resource } of (d as GPUBindGroupDescriptor).entries) {
      const r = resource as { buffer?: GPUBuffer; size?: number; offset?: number } & GPUTextureView
      if (r.buffer) resources.set(r.buffer, r.size ?? r.buffer.size - (r.offset ?? 0))
      else {
        const view = views.get(r)
        if (view) resources.set(view.owner, view.texture.bytes)
      }
    }
    bound.set(made as object, resources)
  })
  for (const kind of ['GPUComputePassEncoder', 'GPURenderPassEncoder']) {
    const proto = g[kind].prototype
    hookAfter(proto, 'setPipeline', (self, [pipeline]) => {
      const work = lookup(self)
      if (!work) return
      let state = passes.get(self)
      if (!state) passes.set(self, (state = { size: 0, seen: new Set() }))
      state.size = sizes.get(pipeline as object) ?? 0
      if (state.seen.has(pipeline)) return
      state.seen.add(pipeline)
      work.programs++
    })
    hookAfter(proto, 'setBindGroup', (self, [, group]) => {
      const work = lookup(self)
      if (!work) return
      let state = passes.get(self)
      if (!state) passes.set(self, (state = { size: 0, seen: new Set() }))
      for (const [resource, bytes] of bound.get(group as object) ?? []) {
        if (state.seen.has(resource)) continue
        state.seen.add(resource)
        if (Number.isNaN(bytes)) work.unsized++
        else work.boundBytes += bytes
      }
    })
    // A vertex or index buffer is read by the draws as a bound buffer is: its slice counts once.
    for (const name of ['setVertexBuffer', 'setIndexBuffer']) {
      hookAfter(proto, name, (self, args) => {
        const work = lookup(self)
        const buffer = (name === 'setVertexBuffer' ? args[1] : args[0]) as GPUBuffer | null
        if (!work || !buffer) return
        // Both calls give their byte offset and size after the buffer (and a slot or a format).
        const [offset, size] = [args[2], args[3]] as [number | undefined, number | undefined]
        let state = passes.get(self)
        if (!state) passes.set(self, (state = { size: 0, seen: new Set() }))
        if (state.seen.has(buffer)) return
        state.seen.add(buffer)
        work.boundBytes += size ?? buffer.size - (offset ?? 0)
      })
    }
    const compute = kind === 'GPUComputePassEncoder'
    /** A direct call of `items` threads or vertices: counted when it has some. */
    const direct = (name: string, items: (a: number[]) => number) =>
      hookAfter(proto, name, (self, args) => {
        const work = lookup(self)
        if (!work) return
        const n = items(args as unknown as number[])
        if (!(n > 0)) return
        work.calls++
        if (compute) {
          const size = passes.get(self)?.size ?? 0
          work.groups += n
          work.invocations += n * size
          if (!size) work.unsized++
        } else work.vertices += n
      })
    direct('dispatchWorkgroups', ([x, y = 1, z = 1]) => x * y * z)
    direct('draw', ([v, i = 1]) => v * i)
    direct('drawIndexed', ([v, i = 1]) => v * i)
    for (const name of ['dispatchWorkgroupsIndirect', 'drawIndirect', 'drawIndexedIndirect'])
      hookAfter(proto, name, (self) => {
        const work = lookup(self)
        if (work) {
          work.indirect++
          work.unsized++
        }
      })
  }
  hookAfter(g.GPURenderPassEncoder.prototype, 'executeBundles', (self, [bundles]) => {
    const work = lookup(self)
    const held = bundles as { length?: number; size?: number }
    if (work && (held.length ?? held.size ?? 1) > 0) {
      work.indirect++
      work.unsized++
    }
  })
}
