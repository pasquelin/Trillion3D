import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'
import {
  createWebgpuBindIdentity,
  type WebgpuBindIdentity,
} from '../../../gpu/bind/bindIdentity.ts'
import { putVec4 } from '../../../gpu/core/fieldLayout.ts'
import { uniformBlock, type UniformBlock } from '../../../gpu/core/uniformBlock.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { BLOOM_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { fullscreenDraw } from '../../../post/filters/fullscreenDraw.ts'
import type { FusedBlend } from '../webgpuKinds.ts'
import type { createBloomPrograms } from './bloomPrograms.ts'
import { BLOOM_LOOK, BLOOM_LOOK_BYTES } from './bloomWgsl.ts'

type BloomPrograms = Awaited<ReturnType<typeof createBloomPrograms>>

/** Writes a `vec4f` of the composite's uniform: the three numbers `rgb` and a 1 where `on`, else 0s. */
function putLook(words: Float32Array, at: number, on: boolean, rgb: readonly number[]) {
  putVec4(words, at, on ? rgb[0] : 0, on ? rgb[1] : 0, on ? rgb[2] : 0, on ? 1 : 0)
}

/** What one bloom of the chain composites with: its look, and its groups over the image, the glow,
 *  the mask and that look, the images the input alternates between each keeping theirs. */
type Composited = { look: UniformBlock; inputs: WebgpuBindIdentity; groups: GPUBindGroup[] }

/**
 * The composite of a glow into the image the next pass reads: the glow times the dirt the mask
 * shows and the image times what the glow left it, as `blend` says, summed. Each bloom of the chain
 * (`nth`) composites with a look of its own, made at its first `draw`, bound in its own groups: the
 * look is a queue write, which every draw of one encoder reads as the last write left it, so two
 * blooms composited in one image through one look would both blend by the second's keep and dirt.
 * The looks go with the bloom (`release`), or with the blooms the chain no longer holds (`keep`).
 */
export function createBloomComposite(device: GPUDevice, programs: BloomPrograms) {
  const paint = fullscreenDraw(BLOOM_PASS)
  const owns: Composited[] = []
  const ownOf = (nth: number) =>
    (owns[nth] ??= {
      look: uniformBlock(device, BLOOM_PASS, BLOOM_LOOK_BYTES),
      inputs: createWebgpuBindIdentity(4),
      groups: [],
    })
  const draw = (
    encoder: GPUCommandEncoder,
    input: GPUTextureView,
    blend: FusedBlend,
    output: GPUTextureView,
    nth: number,
  ) => {
    const { look, inputs, groups } = ownOf(nth)
    const mask = blend.mask ?? programs.filters.empty
    inputs.next[0] = input
    inputs.next[1] = blend.glow
    inputs.next[2] = mask
    inputs.next[3] = look.buffer
    if (inputs.moved())
      groups[inputs.slot] = device.createBindGroup({
        layout: programs.compositeLayout,
        entries: sequentialEntries([
          input,
          blend.glow,
          programs.filters.clamped,
          mask,
          { buffer: look.buffer, size: BLOOM_LOOK_BYTES },
        ]),
      })
    putLook(look.words.f, BLOOM_LOOK.at.keep, blend.keeps, blend.keep)
    putLook(look.words.f, BLOOM_LOOK.at.dirt, blend.mask !== undefined, blend.factor)
    look.send()
    paint(encoder, output, programs.composite, groups[inputs.slot])
  }
  /** The looks of the blooms from the `count`th on retired — the image being encoded may still
   *  name them —, their groups let go with them: the chain holds `count` blooms. */
  const keep = (count: number) => {
    while (owns.length > count) {
      const own = owns.pop()
      if (own) retire(device, own.look.buffer)
    }
  }
  return {
    draw,
    keep,
    /** Every look retired: a bloom drawn again makes another. */
    release: () => keep(0),
  }
}
