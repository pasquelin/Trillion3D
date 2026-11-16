import { groupsOver, CUBE_FACES } from '../../modules/sky/skyLight/layout.ts'
import type { ReflectionCapturePipelines } from './pipelines.ts'
import type { CaptureTargets } from './targets.ts'

/**
 * THE DIFFUSE LIGHT OF A REFLECTION CAPTURE: its cube's light, in layer `layer` of the array, into
 * the four small mips of that cube, with the capture's programs `own` — the exhaustive convolution,
 * convolved into the temporary cube, halved and copied into the mips (`reference`), or the
 * harmonics of the cube summed and evaluated into the mips.
 */
export function encodeCaptureDiffuse(
  own: ReflectionCapturePipelines,
  encoder: GPUCommandEncoder,
  t: CaptureTargets,
  layer: number,
  reference: boolean,
) {
  const pass = encoder.beginComputePass({ label: 'Trillion3D reflection capture diffuse' })
  const run = (pipeline: GPUComputePipeline | undefined, group: GPUBindGroup, side: number) => {
    if (!pipeline) return
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(groupsOver(side), groupsOver(side), CUBE_FACES)
  }
  if (reference) {
    run(own.reference.get(), t.groups.reference, 1 << (t.resultMips.length - 1))
    t.groups.halve.forEach((group, k) =>
      run(own.halve.get(), group, 1 << (t.resultMips.length - 2 - k)),
    )
    pass.end()
    for (const l of t.resultMips) {
      // Temporary mip `m` is the cube of 8 >> m texels, the capture's mip `mips - 4 + m` when it has four small ones.
      const m = t.resultMips.length - 1 - l
      encoder.copyTextureToTexture(
        { texture: t.temporary, mipLevel: m },
        {
          texture: t.filtered,
          mipLevel: t.mips - 1 - l,
          origin: { x: 0, y: 0, z: layer * CUBE_FACES },
        },
        { width: 1 << l, height: 1 << l, depthOrArrayLayers: CUBE_FACES },
      )
    }
    return
  }
  const sums = own.cube.pipelines.capturedIrradiance.get()
  if (sums) {
    pass.setPipeline(sums)
    pass.setBindGroup(0, t.groups.harmonics)
    pass.dispatchWorkgroups(1)
  }
  t.resultMips.forEach((l) => run(own.sh.get(), t.groups.sh[layer][l], 1 << l))
  pass.end()
}
