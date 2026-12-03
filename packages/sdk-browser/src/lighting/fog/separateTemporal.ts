import { programSwapped, type LandingGate } from '../deferred/compileLedger.ts'
import { resetStamps, stampFor } from '../../gpu/core/stampOnSubmit.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { copyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import {
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { dispatchOn, layoutStagesOf } from '../../gpu/core/computeStages.ts'
import { putVec4 } from '../../gpu/core/fieldLayout.ts'
import { standInTexture } from '../../gpu/core/standIns.ts'
import { uniformBlock } from '../../gpu/core/uniformBlock.ts'
import { FOG_TEMPORAL_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { historyFormatsOf } from '../../post/taa/historyShape.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import {
  fogTemporalWgsl,
  TEMPORAL_BINDINGS as T,
  TEMPORAL_ENTRY,
  TEMPORAL_GROUP,
  TEMPORAL_LAYOUT,
} from './separateTemporalWgsl.ts'

/**
 * THE TEMPORAL FILTER OF THE FOG TEXTURE'S SECOND LEVEL: when the screen-space scattering asks for it,
 * the colour texture's first level is filtered in time by a history of its own — the camera's motion
 * from the depth, the history held to the box of the pixel and its neighbours, a share of the new
 * image toward a fixed one by the motion — and the result, averaged 2 by 2, is the texture's second
 * level, the blur chain going on from the third (`separate.ts`). The history is kept in the format the
 * temporal pass keeps its own in (`historyFormatsOf`), two textures taking turns.
 */

/** What an image tells the filter. */
export interface TemporalInput {
  /** The clip positions of this image in the last image's. */
  readonly clipToPrevClip: ArrayLike<number>
  /** The weight of the new image in the blend. */
  readonly currentWeight: number
  /** The exposure the image is shown at, and the pre-exposure it holds its light under. */
  readonly shown: number
  readonly preExposure: number
  /** Whether the history is dropped: a camera cut, or an image the history did not follow. */
  readonly cut: boolean
  /** The image's slot among eight, which the dither follows. */
  readonly slot: number
  /** The scene's depth and the vectors (the flags of the surface in green), none where it has none. */
  readonly depth: GPUTextureView
  readonly vectors: GPUTextureView | undefined
  /** Whether the packed history format is wanted where the device stores to it. */
  readonly packed: boolean
}

/** The filter's stages, one by history format, each made off the frame at its first ask
 *  (`stageOf`), and the history format the setting `packed` asks on the device (`formatOf`). */
function fogTemporalStages(device: GPUDevice, failed: (error: unknown) => void) {
  const stages = new Map<GPUTextureFormat, ReturnType<typeof stageFor>>()
  const makeStage = layoutStagesOf(device, FOG_TEMPORAL_PASS)
  function stageFor(format: GPUTextureFormat) {
    const module = device.createShaderModule({
      label: FOG_TEMPORAL_PASS,
      code: fogTemporalWgsl(format),
    })
    const stage = makeStage(format, module, TEMPORAL_ENTRY, [
      computeUniformEntry(T.uniform),
      computeTextureEntry(T.colour, 'float'),
      computeTextureEntry(T.depth, 'depth'),
      computeTextureEntry(T.vectors, 'uint'),
      computeTextureEntry(T.history, 'float'),
      computeSamplerEntry(T.sampler, 'filtering'),
      computeStorageTextureEntry(T.historyOut, format),
      computeStorageTextureEntry(T.levelOut, HDR_FORMAT),
    ])
    stage.pipeline.prepare().catch(failed)
    return stage
  }
  return {
    formatOf: (packed: boolean) => historyFormatsOf(device.features, packed).color,
    stageOf: (format: GPUTextureFormat) => entryOf(stages, format, stageFor),
  }
}

/** The filter's groups by turn, each kept while the views it binds are the image's (`of`), and
 *  forgotten with the history (`clear`): the uniform `buffer`, the bilinear `sampler`, the views. */
function fogTemporalGroups(device: GPUDevice, buffer: GPUBuffer, sampler: GPUSampler) {
  const groups: (
    { layout: GPUBindGroupLayout; views: GPUTextureView[]; group: GPUBindGroup } | undefined
  )[] = [undefined, undefined]
  return {
    /** The group of turn `turn`, made again where a view it binds changed. */
    of(turn: number, layout: GPUBindGroupLayout, views: GPUTextureView[]) {
      const kept = groups[turn]
      if (kept && kept.layout === layout && kept.views.every((view, at) => view === views[at]))
        return kept.group
      const [colour, depth, vectors, past, now, level] = views
      const group = device.createBindGroup({
        label: FOG_TEMPORAL_PASS,
        layout,
        entries: [
          { binding: T.uniform, resource: { buffer } },
          { binding: T.colour, resource: colour },
          { binding: T.depth, resource: depth },
          { binding: T.vectors, resource: vectors },
          { binding: T.history, resource: past },
          { binding: T.sampler, resource: sampler },
          { binding: T.historyOut, resource: now },
          { binding: T.levelOut, resource: level },
        ],
      })
      groups[turn] = { layout, views, group }
      return group
    },
    clear: () => void groups.fill(undefined),
  }
}

/** The history's two textures, of `format` and `width × height`, and their views. */
interface FogHistory {
  textures: [GPUTexture, GPUTexture]
  views: [GPUTextureView, GPUTextureView]
  format: GPUTextureFormat
  width: number
  height: number
}

/** The history's two textures of `format` and `width × height`, made. */
function historyTextures(
  device: GPUDevice,
  format: GPUTextureFormat,
  width: number,
  height: number,
): FogHistory {
  const make = () =>
    device.createTexture({
      label: FOG_TEMPORAL_PASS,
      size: [width, height],
      format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    })
  const textures: [GPUTexture, GPUTexture] = [make(), make()]
  const views: [GPUTextureView, GPUTextureView] = [
    textures[0].createView(),
    textures[1].createView(),
  ]
  return { textures, views, format, width, height }
}

/**
 * The filter's history and what follows it from an image to the next (`state`): its textures
 * (`held`), the one read (`turn`), the pre-exposure it was written under (none before it holds an
 * image) and the rect the last image drew in it; and the groups binding them (`fogTemporalGroups`).
 */
function fogTemporalHistory(device: GPUDevice, buffer: GPUBuffer, sampler: GPUSampler) {
  const state = {
    held: undefined as FogHistory | undefined,
    turn: 0,
    writtenUnder: 0,
    drawnBefore: [1, 1] as readonly [number, number],
  }
  const groups = fogTemporalGroups(device, buffer, sampler)
  /** Lets go of the history (the next image starts it again). */
  function release() {
    if (state.held) for (const texture of state.held.textures) retire(device, texture)
    state.held = undefined
    state.writtenUnder = 0
    // The images in flight wrote the textures let go: none of their turns is the new history's.
    resetStamps(state)
    groups.clear()
  }
  /** The history of `format` and `width × height`, made again where it is not that one; whether
   *  it was made (fresh: the image starts it). */
  function historyFor(format: GPUTextureFormat, width: number, height: number) {
    const { held } = state
    if (held && held.width === width && held.height === height && held.format === format)
      return false
    release()
    state.held = historyTextures(device, format, width, height)
    return true
  }
  return {
    state,
    release,
    historyFor,
    /** The group of this turn: `colour`, `depth`, `vectors` and `level` beside the history's two
     *  textures, the one read and the one written. */
    groupOf(
      layout: GPUBindGroupLayout,
      colour: GPUTextureView,
      depth: GPUTextureView,
      vectors: GPUTextureView,
      level: GPUTextureView,
    ) {
      const { held, turn } = state
      const { views } = held!
      return groups.of(turn, layout, [colour, depth, vectors, views[turn], views[1 - turn], level])
    },
    /** The next image's turn, after one drawn in `drawn` under the pre-exposure `preExposure`, once
     *  `encoder`, which drew it, is submitted (`stampFor`): a dropped image leaves it. */
    advance(
      encoder: GPUCommandEncoder,
      { width, height }: { readonly width: number; readonly height: number },
      preExposure: number,
    ) {
      const next = stampFor(encoder, state)
      next.turn = 1 - state.turn
      const before = (next.drawnBefore ??= [0, 0]) as [number, number]
      before[0] = width
      before[1] = height
      next.writtenUnder = preExposure
    },
  }
}

/** Writes the uniform `block` for an image drawn in the rect `drawn` of a texture of `allocated`,
 *  of `input`, the history `fresh` or the last image's of the rect `drawnBefore`, written under the
 *  pre-exposure `writtenUnder`. */
function writeTemporalUniform(
  block: ReturnType<typeof uniformBlock>,
  input: TemporalInput,
  allocated: { readonly width: number; readonly height: number },
  { width, height }: { readonly width: number; readonly height: number },
  fresh: boolean,
  { drawnBefore, writtenUnder }: { drawnBefore: readonly [number, number]; writtenUnder: number },
) {
  const f = block.words.f,
    at = TEMPORAL_LAYOUT.at
  copyMatrix4(f, input.clipToPrevClip, at.clipToPrevClip)
  putVec4(f, at.size, width, height, 1 / width, 1 / height)
  putVec4(
    f,
    at.history,
    allocated.width,
    allocated.height,
    fresh ? width : drawnBefore[0],
    fresh ? height : drawnBefore[1],
  )
  putVec4(
    f,
    at.params,
    input.currentWeight,
    input.shown,
    writtenUnder > 0 ? input.preExposure / writtenUnder : 1,
    input.cut || fresh ? 1 : 0,
  )
  putVec4(block.words.u, at.frame, input.slot)
  block.send()
}

/** The filter of a device: its stages by the history format, made off the frame, and the history. */
export function createFogTemporalGpu(device: GPUDevice, failed: (error: unknown) => void) {
  const block = uniformBlock(device, FOG_TEMPORAL_PASS, TEMPORAL_LAYOUT.words * 4)
  const sampler = device.createSampler({
    label: FOG_TEMPORAL_PASS,
    magFilter: 'linear',
    minFilter: 'linear',
  })
  const noVectors = standInTexture(device, FOG_TEMPORAL_PASS, 'rg32uint')
  const noVectorsView = noVectors.createView()
  const { formatOf, stageOf } = fogTemporalStages(device, failed)
  const history = fogTemporalHistory(device, block.buffer, sampler)
  const { state } = history
  return {
    /** Whether the stage of the history format `input` asks is compiled, swapped in otherwise: no frame held, its landing
     *  told `gate` (`programSwapped`). */
    ready: (packed: boolean, gate: LandingGate) =>
      programSwapped(device, stageOf(formatOf(packed)).pipeline, gate),
    /** Bytes of the history. */
    get bytes() {
      const { held } = state
      return held ? held.width * held.height * 2 * (held.format === 'rg11b10ufloat' ? 4 : 8) : 0
    },
    /** Lets go of the history, where the filter does not run. */
    release: history.release,
    /**
     * Filters `colour` (the first level of a texture of the size `allocated`, of which the rect `drawn` is the image) into
     * `level` (its second), keeping the result as the history of the next image, which the size of the rect drawn does not cut.
     */
    run(
      encoder: GPUCommandEncoder,
      colour: GPUTextureView,
      level: GPUTextureView,
      allocated: { readonly width: number; readonly height: number },
      drawn: { readonly width: number; readonly height: number },
      input: TemporalInput,
    ) {
      const format = formatOf(input.packed)
      const stage = stageOf(format)
      // Fresh where made now, and where no image submitted wrote it since it was made (`writtenUnder`
      // stamped at the submit): a retry after an image dropped finds no history in it.
      const made = history.historyFor(format, allocated.width, allocated.height)
      const fresh = made || state.writtenUnder === 0
      writeTemporalUniform(block, input, allocated, drawn, fresh, state)
      const vectors = input.vectors ?? noVectorsView
      const group = history.groupOf(stage.layout, colour, input.depth, vectors, level)
      const pass = encoder.beginComputePass({ label: FOG_TEMPORAL_PASS })
      const across = ceilDiv(drawn.width, TEMPORAL_GROUP),
        down = ceilDiv(drawn.height, TEMPORAL_GROUP)
      dispatchOn(pass, stage.pipeline, group, across, down)
      pass.end()
      history.advance(encoder, drawn, input.preExposure)
    },
    dispose() {
      history.release()
      noVectors.destroy()
      block.buffer.destroy()
    },
  }
}
