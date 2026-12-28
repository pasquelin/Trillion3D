import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { DEPTH_FORMAT, HDR_FORMAT } from '../../scene/targetFormats.ts'
import {
  WATER_DEPTH_FORMAT,
  WATER_MASK_FORMAT,
  WATER_NORMALS_FORMAT,
  WATER_SPECULAR_FORMAT,
  WATER_SUN_FORMAT,
} from './waterLayout.ts'
import { attachmentUsage } from '../../gpu/core/attachmentTexture.ts'
import { bindableBuffer } from '../../gpu/core/storageBuffer.ts'

/** The textures made only where a pass reads them: the refraction mask, and the sun apart from the rest of the light. */
export interface WaterExtraTextures {
  masked: boolean
  separate: boolean
}

/** The textures of the water pass at the size of the render targets, which the passes attach beside them: the copy of
 *  the scene at `1 / factor`, the water's depth, the water's surface, and the mask and the separated sun
 *  where a pass reads them (`masked`, `separate`). */
export function waterTextures(
  device: GPUDevice,
  width: number,
  height: number,
  factor: number,
  { masked, separate }: WaterExtraTextures,
) {
  const render = attachmentUsage()
  const copy = { width: ceilDiv(width, factor), height: ceilDiv(height, factor) },
    full = { width, height }
  const texture = (label: string, format: GPUTextureFormat, usage: number, size = full) =>
    device.createTexture({ label: `Trillion3D water ${label}`, size, format, usage })
  return {
    sceneColor: texture('scene color', HDR_FORMAT, render, copy),
    sceneDepth: texture('scene depth', WATER_DEPTH_FORMAT, render, copy),
    waterDepth: texture(
      'depth',
      DEPTH_FORMAT,
      render | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
    ),
    mask: masked ? texture('refraction mask', WATER_MASK_FORMAT, render) : undefined,
    normals: texture('normals', WATER_NORMALS_FORMAT, render),
    specular: texture('specular', WATER_SPECULAR_FORMAT, render),
    sun: separate ? texture('sun', WATER_SUN_FORMAT, render) : undefined,
  }
}

/** The views of the water pass's textures. */
export const waterViews = (textures: ReturnType<typeof waterTextures>) => ({
  sceneColor: textures.sceneColor.createView(),
  sceneDepth: textures.sceneDepth.createView(),
  waterDepth: textures.waterDepth.createView({ aspect: 'depth-only' }),
  mask: textures.mask?.createView(),
  normals: textures.normals.createView(),
  specular: textures.specular.createView(),
  sun: textures.sun?.createView(),
})

/** The tiles' buffers: two bits a tile (it holds water; the sky is behind that water), the list, the indirect draw's arguments (six vertices a tile), the arguments of
 *  the indirect dispatch a workgroup a listed tile (`csWaterDispatch`) and the count of the list as a uniform. */
export function waterTileBuffers(device: GPUDevice, tilesAcross: number, tilesDown: number) {
  const buffer = (label: string, bytes: number, usage: number) =>
    bindableBuffer(device, `Trillion3D water ${label}`, bytes, usage)
  const tiles = tilesAcross * tilesDown
  const tileMask = buffer(
    'tile mask',
    ceilDiv(tiles, 32) * 8,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  )
  const tileList = buffer('tile list', tiles * 4, GPUBufferUsage.STORAGE)
  const tileArgs = buffer(
    'tile arguments',
    16,
    GPUBufferUsage.STORAGE |
      GPUBufferUsage.INDIRECT |
      GPUBufferUsage.COPY_DST |
      GPUBufferUsage.COPY_SRC,
  )
  // The draw of a tile is six vertices; the instance count is the list's, counted each image.
  device.queue.writeBuffer(tileArgs, 0, new Uint32Array([6, 0, 0, 0]))
  const tileDispatch = buffer('tile dispatch', 12, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT)
  const tileCount = buffer('tile count', 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
  return { tileMask, tileList, tileArgs, tileDispatch, tileCount }
}
