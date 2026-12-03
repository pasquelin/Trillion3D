import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { madeBytesOf } from '../../gpu/core/textureBytes.ts'
import {
  layoutDimensions,
  paddedBrickSide,
  type BakedLightVolumeCell,
  type BakedLightVolumeCellData,
  type BakedLightVolumeData,
} from '../../../../sdk-core/src/lighting/bakedLightVolumeFile.ts'
import { bricksOf, brickBytes, createCellStreamer } from './cells.ts'
import {
  createBakedLightVolumeTextures,
  bakedLightVolumeGroupEntries,
} from '../../lighting/bakedLightVolume/textures.ts'
import {
  BAKED_LIGHT_VOLUME_VIEW_WORDS,
  writeBakedLightVolumeView,
} from '../../lighting/bakedLightVolume/view.ts'

/** What streams the finest bricks into a lightmap: the reader of a cell, the memory in megabytes the
 *  loaded bricks may take, and what is told of a cell that fails or does not fit. */
export interface CellStreaming {
  readonly read: (
    cell: BakedLightVolumeCell,
    signal: AbortSignal,
  ) => Promise<BakedLightVolumeCellData>
  readonly memoryMb: number
  readonly report: (code: string, detail?: unknown) => void
}

/**
 * THE BAKED LIGHT VOLUME ON THE GPU, made once for a session's lightmap and kept for its life: the
 * nine textures (`textures.ts`), the bilinear sampler they are read through, and the view block that
 * finds a position in them (`view.ts`), written shown. A lightmap with cells (`cells.ts`) has its
 * atlas made with room for the bricks they bring, as many as `memoryMb` holds at most, and a
 * streamer that fills it (`update`). Whether the lightmap is read is the `bakedLightVolume`
 * setting's, which the passes that read it ask (`frame.ts`), not the resources'.
 */
export function createBakedLightVolumeGpu(
  device: GPUDevice,
  data: BakedLightVolumeData,
  streaming?: CellStreaming,
) {
  const total = data.cells ? data.cells.list.reduce((sum, cell) => sum + cell.bricks, 0) : 0
  const room = streaming
    ? Math.min(total, Math.floor((streaming.memoryMb * 2 ** 20) / brickBytes(data)))
    : 0
  const base = room ? bricksOf(data) : 0
  const layout = layoutDimensions(base + room)
  const atlas = room
    ? (layout.map((n) => n * paddedBrickSide(data.brickSize)) as [number, number, number])
    : data.atlasSize
  const textures = createBakedLightVolumeTextures(device, data, undefined, atlas)
  const view = device.createBuffer({
    label: 'Trillion3D baked light volume view',
    size: BAKED_LIGHT_VOLUME_VIEW_WORDS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const block = new Float32Array(BAKED_LIGHT_VOLUME_VIEW_WORDS)
  writeBakedLightVolumeView(block, 0, data, true, atlas)
  device.queue.writeBuffer(view, 0, block)
  const sampler = postSamplers(device).clamped
  const streamer =
    room && streaming
      ? createCellStreamer(device, data, {
          room,
          base,
          textures: textures.textures,
          read: streaming.read,
          report: streaming.report,
        })
      : undefined
  return {
    data,
    /** Loads the cells of the finest bricks within `range` metres of `eye`, lets go of the others. */
    update: (eye: ArrayLike<number>, range: number) => streamer?.update(eye, range),
    /** The bind group entries of the lightmap's bindings from `first`
     *  (eleven of them). */
    entries: (first: number) =>
      bakedLightVolumeGroupEntries(first, { buffer: view }, sampler, textures),
    /** The bytes of the textures and the view block: what a retire of the whole gives back
     *  (`retireDisposable`). */
    bytes: madeBytesOf([...textures.textures, view]),
    /** Frees the textures and the view block at once. */
    dispose() {
      streamer?.dispose()
      textures.destroy()
      view.destroy()
    },
  }
}

/** The lightmap on the GPU (`createBakedLightVolumeGpu`). */
export type BakedLightVolumeGpu = ReturnType<typeof createBakedLightVolumeGpu>
