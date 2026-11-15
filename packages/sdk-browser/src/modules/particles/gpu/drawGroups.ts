// The particle draw's group layout and a pool's group (`webgpuParticleDraw.ts`): the group binds the
// pool's words, its arena's state and tables, the image's depth, its picture and its sorted list,
// made once and kept until one of what it binds is made again.
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../../../gpu/core/computeBindings.ts'
import { filterPrograms } from '../../../post/filters/filterPrograms.ts'
import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { PARTICLE_DRAW_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { DRAW_FLOATS } from '../drawWords.ts'
import type { DrawState } from './webgpuParticleDraw.ts'

/** The draw's group layout: its words — the slot of the image's draw at a dynamic offset
 *  (`DRAW_SLOTS`) —, the pool's arena's state, the opaque depth, the arena's tables — its curves', a
 *  mesh's corners —, a flipbook's picture and its sampler, and a sorted pool's list. */
export const drawLayout = (device: GPUDevice) => {
  const { VERTEX, FRAGMENT } = GPUShaderStage
  return device.createBindGroupLayout({
    label: PARTICLE_DRAW_PASS,
    entries: [
      computeUniformEntry(0, { hasDynamicOffset: true }, VERTEX | FRAGMENT),
      computeBufferEntry(1, 'read-only-storage', VERTEX),
      computeTextureEntry(2, 'depth', '2d', FRAGMENT),
      computeBufferEntry(3, 'read-only-storage', VERTEX),
      computeTextureEntry(4, 'float', '2d', FRAGMENT),
      computeSamplerEntry(5, 'filtering', FRAGMENT),
      computeBufferEntry(6, 'read-only-storage', VERTEX),
    ],
  })
}

/** `kept`'s group on `layout`, made again only when the depth target, its picture, its list or its
 *  place changed (`kept.depth` forgotten), or its arena's buffers are not the ones it was made over
 *  — grown, or another arena's (`Arena.generation`, a stamp no two arenas share) —; `empty` bound
 *  where it has no list, an empty image where it has no picture. */
export function drawGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  empty: GPUBuffer,
  kept: DrawState,
  depth: GPUTextureView,
) {
  const { arena } = kept
  if (kept.depth !== depth || kept.drawnOn !== arena.generation) {
    const picture = kept.picture ?? filterPrograms(device).empty
    const entries = sequentialEntries([
      { buffer: kept.draw, size: DRAW_FLOATS * 4 },
      { buffer: arena.state },
      depth,
      { buffer: arena.tables },
      picture,
      postSamplers(device).mipped,
      { buffer: kept.sortList ?? empty },
    ])
    kept.drawn = device.createBindGroup({ label: PARTICLE_DRAW_PASS, layout, entries })
    kept.depth = depth
    kept.drawnOn = arena.generation
  }
  return kept.drawn!
}
