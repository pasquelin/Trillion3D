import { wholeBuffer } from '../../gpu/core/computeBindings.ts'

/** The maker of a family of passes' bind groups: the group of the pass `name`, labelled `label` and the name, over its layout
 *  in `layouts`, binding the family's parameters `params` at `binding` and then the entries given. */
export const paramsGroupMaker =
  <N extends string>(
    device: GPUDevice,
    layouts: Record<N, GPUBindGroupLayout>,
    params: GPUBuffer,
    binding: number,
    label: string,
  ) =>
  (name: N, ...entries: GPUBindGroupEntry[][]) =>
    device.createBindGroup({
      label: `${label} ${name}`,
      layout: layouts[name],
      entries: [{ binding, resource: wholeBuffer(params) }, ...entries.flat()],
    })
