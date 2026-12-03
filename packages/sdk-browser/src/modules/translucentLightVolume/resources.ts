import { sizedBuffer } from '../../gpu/core/sizedBuffer.ts'
import { allocatedTextures, createHeldTextures, listedBytes } from '../../gpu/core/heldTextures.ts'
import type { ResourceAllocator } from '../../gpu/core/resourceAllocator.ts'
import { clearVolumeView, standInBuffer, standInTexture } from '../../gpu/core/standIns.ts'
import { uniformBlock } from '../../gpu/core/uniformBlock.ts'
import { createProgramGroups } from '../../gpu/bind/programGroups.ts'
import {
  MARK_FORMAT,
  TRANSLUCENCY_FRAME_BYTES,
  VOLUME_FORMAT,
  markExtent,
  markedCells,
  volumeExtent,
} from '../../lighting/translucency/layout.ts'
import { askVolumeStages } from './volumePrograms.ts'

/** Whether the blur writes a volume of its own: it does, unless the temporal filter's volume — the history too — is the one
 *  read, the blur off. */
export const madeByBlur = (temporal: boolean, blur: boolean) => !temporal || blur

/** The textures of a volume of `dim` cells a side, asked of `allocator`, all of the one layout (`volumeExtent`): the one the injection
 *  writes, the volumes the temporal filter writes — two, taking turns, the one before being the history — and the
 *  volume the blur writes (`madeByBlur`), which the surfaces sample. */
function volumeTextures(
  allocator: ResourceAllocator,
  dim: number,
  temporal: boolean,
  blur: boolean,
  marking: boolean,
) {
  const size = volumeExtent(dim)
  const volume = (label: string) =>
    allocator.texture(label, size, VOLUME_FORMAT, { dimension: '3d' })
  return {
    dim,
    injected: volume('injected'),
    history: temporal ? [volume('temporal 0'), volume('temporal 1')] : [],
    blurred: madeByBlur(temporal, blur) ? volume('blurred') : undefined,
    marks: marking ? marksOf(allocator, dim) : undefined,
  }
}

/** The marks of a volume of `dim` cells a side (`translucentLightVolumeMarkVoxels`): the cells the surfaces marked, the dilated marks — two, taking
 *  turns, the one before being the history — and the list of the dilated cells, how many it holds and the dispatch over it. */
function marksOf(allocator: ResourceAllocator, dim: number) {
  const size = markExtent(dim)
  const marks = (label: string) => allocator.texture(label, size, MARK_FORMAT, { dimension: '3d' })
  return {
    marked: marks('marked'),
    dilated: [marks('dilated 0'), marks('dilated 1')] as const,
    list: allocator.buffer('marked cells', markedCells(dim), 'storage'),
    count: allocator.buffer('marked count', 1, 'storage'),
    args: allocator.buffer('marked args', 3, 'args'),
  }
}

/** The bind groups of the passes (the marks' four after the three of the volume), kept while what they name holds: two identities each, the images taking turns
 *  (the temporal filter's volumes' ping and pong). */
export function createTranslucencyGroups() {
  return {
    inject: createProgramGroups(),
    injectSampled: createProgramGroups(),
    temporal: createProgramGroups(),
    blur: createProgramGroups(),
    clear: createProgramGroups(),
    dilate: createProgramGroups(),
    gather: createProgramGroups(),
    args: createProgramGroups(),
  }
}
/** The groups of the volume's passes. */
export type TranslucencyGroups = ReturnType<typeof createTranslucencyGroups>

/** What the passes bind where the cells are not marked: marks of one empty cell, and lists of no cells. */
function createMarkStandIns(device: GPUDevice) {
  const markStandIn = standInTexture(
    device,
    'Trillion3D translucent light volume no marks',
    MARK_FORMAT,
    { dimension: '3d' },
  )
  const listStandIn = standInBuffer(
    device,
    'Trillion3D translucent light volume no marked cells',
    16,
    GPUBufferUsage.STORAGE,
  )
  return { markStandIn, markView: markStandIn.createView({ dimension: '3d' }), listStandIn }
}

/** Whether the held textures are those the settings ask: the cells' count, the temporal filter's history, the blur's and the marks. */
function texturesMatch(
  textures: ReturnType<typeof volumeTextures>,
  dim: number,
  temporal: boolean,
  blur: boolean,
  marking: boolean,
) {
  return (
    textures.dim === dim &&
    (textures.history.length === 2) === temporal &&
    !!textures.blurred === madeByBlur(temporal, blur) &&
    !!textures.marks === marking
  )
}

/**
 * WHAT THE VOLUME'S PASSES ARE MADE OF, made once (`createTranslucentLightVolumeGpu`): the frame's uniform, the device's programs asked
 * off the frame (`askVolumeStages`: before the session's first image the frames wait for those still compiling — none where a layer
 * lit from the volume compiled them before it joined —, after it they are started, no frame held), the list of ranks the lights of the cascades are named in, the textures of the cells' count
 * the settings ask — made again, the old ones retired, when it changes, the device's budget to refuse them —, and the stand-in
 * volume a filter reads where it has none to read.
 */
export function createTranslucencyResources(device: GPUDevice, failed: (error: unknown) => void) {
  const frame = uniformBlock(
    device,
    'Trillion3D translucent light volume frame',
    TRANSLUCENCY_FRAME_BYTES,
  )
  const { inject, temporal, blur, programs, markedPipelines, sampledInject } = askVolumeStages(
    device,
    failed,
  )
  const held = createHeldTextures<ReturnType<typeof volumeTextures>>(device)
  const { markStandIn, markView, listStandIn } = createMarkStandIns(device)
  const ranks = createRanks(device)
  return {
    frame,
    inject,
    temporal,
    blur,
    /** The injection, the temporal filter and the blur as the one set they are swapped in as. */
    programs,
    /** The pipelines of the marked cells, asked at the first call (they compile off the frame). */
    markedPipelines,
    sampledInject,
    markStandIn: markView,
    listStandIn,
    get generation() {
      return held.generation
    },
    get bytes() {
      return held.bytes
    },
    /** The texture a filter reads as a volume where it has none: one cell. */
    get volumeStandIn() {
      return clearVolumeView(device)
    },
    /** The buffer of ranks, at least `words` long: grown (the old one retired) where it is not. */
    ranksOf: ranks.of,
    release: held.release,
    /** The textures of `dim` cells a side, with the temporal filter's where `temporal` and the blur's where it makes the volume
     *  (`madeByBlur`): the held ones where they are those, else new ones — none where the device's budget refuses them. */
    texturesOf(dim: number, temporal: boolean, blur: boolean, marking: boolean) {
      return held.texturesOf(
        (textures) => texturesMatch(textures, dim, temporal, blur, marking),
        () => textureRequest(device, dim, temporal, blur, marking),
      )
    },
    /** Destroys all of it at once: given back whole after the image that may name it
     *  (`retireDisposable`, `disposeTranslucentLightVolume`), none of it retired a second time. */
    dispose() {
      held.destroy()
      markStandIn.destroy()
      listStandIn.destroy()
      frame.buffer.destroy()
      ranks.destroy()
    },
  }
}

/** The list of ranks the lights of the cascades are named in (`createTranslucencyResources`): one
 *  buffer, grown where a frame names more, the old one retired. */
function createRanks(device: GPUDevice) {
  let ranks: GPUBuffer | undefined
  return {
    /** The buffer, at least `words` long. */
    of(words: number) {
      return (ranks = sizedBuffer(
        device,
        ranks,
        Math.max(words, 64) * 4,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        'Trillion3D translucent light volume lights',
      ))
    },
    /** Destroys the buffer at once: its holder is given back after the image (`dispose`). */
    destroy() {
      ranks?.destroy()
      ranks = undefined
    },
  }
}

/** What the held textures ask to make the volume's textures: their bytes, their name, and how. */
function textureRequest(
  device: GPUDevice,
  dim: number,
  temporal: boolean,
  blur: boolean,
  marking: boolean,
) {
  const list = (allocator: ResourceAllocator) =>
    volumeTextures(allocator, dim, temporal, blur, marking)
  return {
    asked: listedBytes(list),
    what: 'the translucent light volume',
    make: () => allocatedTextures(device, 'Trillion3D translucent light volume', list),
  }
}
