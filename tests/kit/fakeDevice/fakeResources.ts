// The creations of `fakeDevice()` beside its buffers (`fakeBuffers.ts`): a texture as the device
// makes it, a pipeline's group layouts, and the refusal a test asks of an allocation.
import { textureExtent } from '../../../packages/sdk-browser/src/gpu/core/textureExtent.ts'
import {
  formatTexelCost,
  texelBytesOf,
} from '../../../packages/sdk-browser/src/gpu/core/textureBytes.ts'
import {
  hideBacking,
  numbersOf,
  type FakeDeviceOptions,
  type FakeTexture,
  type Numbers,
} from './fakeRecords.ts'
import { raiseOutOfMemory, untag, type ErrorScope } from './fakeWebgpuDevice.ts'
import { bytesOf } from './globals.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'

/** What a `writeTexture` of `size` to `texture` sends out of `data`, copied, and its layout there:
 *  from its offset to its last row's last texel, a compressed format's rows those of its blocks. A
 *  table written piece by piece is handed over whole at each piece: a copy of it all a piece would
 *  hold gigabytes for a world of a few thousand actors. */
export function textureWindow(
  { format }: GPUTexture,
  data: GPUAllowSharedBufferSource,
  layout: GPUTexelCopyBufferLayout,
  size: GPUExtent3D,
) {
  const held = numbersOf(data),
    { BYTES_PER_ELEMENT: width } = held,
    [across, height, layers] = textureExtent(size),
    // Every compressed format the ledger counts has blocks of 4 × 4 texels; one it does not count is
    // copied by whole rows.
    side = formatTexelCost(format) && !texelBytesOf(format) ? 4 : 1,
    rows = ceilDiv(height, side),
    { offset = 0, bytesPerRow, rowsPerImage = rows } = layout
  const row = ceilDiv(across, side) * formatTexelCost(format) * side * side || bytesPerRow,
    before = ((layers - 1) * rowsPerImage + rows - 1) * (bytesPerRow ?? 0),
    first = Math.floor(offset / width),
    end = row === undefined ? undefined : ceilDiv(offset + before + row, width)
  return {
    data: held.slice(first, end) as Numbers,
    layout: first ? { ...layout, offset: offset - first * width } : layout,
  }
}

/** What a creation that refuses leaves, by `refuse`: a throw, or an out-of-memory error in the
 *  innermost scope open. */
export function refusing(refuse: FakeDeviceOptions['refuse'], scopes: readonly ErrorScope[]) {
  return (descriptor: GPUBufferDescriptor | GPUTextureDescriptor) => {
    const refusal = refuse?.(descriptor)
    if (refusal === 'throw') throw new Error('NO_MEMORY')
    if (refusal !== 'oom') return
    raiseOutOfMemory(scopes, 'Out of memory')
  }
}

/** The 32-bit integer formats a texture keeps words of: the record tables'. */
const RECORD_FORMATS = new Set<GPUTextureFormat>(['rgba32uint', 'r32uint'])

/** Words a texel of `texture`'s record format holds (`texelBytesOf`). */
const channelsOf = (texture: FakeTexture) => texelBytesOf(texture.format) / 4

/** The words of a record-format texture, made at the first use: zeros before a write. */
export function textureWords(texture: FakeTexture) {
  texture.words ??= new Uint32Array(
    texture.width * texture.height * texture.depthOrArrayLayers * channelsOf(texture),
  )
  return texture.words
}

/** The words of `size` texels from `origin`, as `queue.writeTexture` lays them, written into a
 *  32-bit integer texture's own (`FakeTexture.words`): the record tables the kernels' doubles read
 *  (`../../../packages/sdk-browser/src/gpu/core/recordTexture.ts`). Another format keeps none. */
export function writeTexels(
  destination: GPUTexelCopyTextureInfo,
  data: GPUAllowSharedBufferSource,
  layout: GPUTexelCopyBufferLayout,
  size: GPUExtent3D,
) {
  const texture = destination.texture as unknown as FakeTexture
  if (!RECORD_FORMATS.has(texture.format)) return
  const channels = channelsOf(texture),
    held = textureWords(texture)
  const bytes = bytesOf(data),
    into = new Uint8Array(held.buffer, held.byteOffset, held.byteLength)
  const [x, y, z] = originOf(destination.origin)
  const [width, rows, layers] = textureExtent(size)
  const rowBytes = layout.bytesPerRow ?? width * channels * 4,
    imageRows = layout.rowsPerImage ?? rows
  for (let layer = 0; layer < layers; layer++)
    for (let row = 0; row < rows; row++) {
      const from = (layout.offset ?? 0) + (layer * imageRows + row) * rowBytes,
        to = (((z + layer) * texture.height + y + row) * texture.width + x) * channels
      into.set(bytes.subarray(from, from + width * channels * 4), to * 4)
    }
}

/** An origin, a dictionary or a sequence, as three numbers. */
function originOf(o: GPUOrigin3D = []) {
  if (Array.isArray(o)) return [o[0] ?? 0, o[1] ?? 0, o[2] ?? 0]
  const d = o as GPUOrigin3DDict
  return [d.x ?? 0, d.y ?? 0, d.z ?? 0]
}

/** The words of `size` texels copied from one 32-bit integer texture into another, as
 *  `copyTextureToTexture` moves them: a record table's growth (`recordTexture.ts`). A source no
 *  write reached holds zeros; another format keeps none. */
export function copyTexels(
  from: GPUTexelCopyTextureInfo,
  to: GPUTexelCopyTextureInfo,
  size: GPUExtent3D,
) {
  const source = from.texture as unknown as FakeTexture,
    target = to.texture as unknown as FakeTexture
  if (!RECORD_FORMATS.has(target.format) || !source.words) return
  const channels = channelsOf(target),
    held = textureWords(target)
  const [sx, sy, sz] = originOf(from.origin),
    [tx, ty, tz] = originOf(to.origin),
    [width, rows, layers] = textureExtent(size)
  for (let layer = 0; layer < layers; layer++)
    for (let row = 0; row < rows; row++) {
      const at = (((sz + layer) * source.height + sy + row) * source.width + sx) * channels,
        into = (((tz + layer) * target.height + ty + row) * target.width + tx) * channels
      held.set(source.words.subarray(at, at + width * channels), into)
    }
}

/** A texture as the device makes it of the descriptor it took (`asWebgpuDevice`): that descriptor,
 *  its size read out — a `GPUExtent3D`, as a dictionary or a sequence —, the views made of it,
 *  each the descriptor the device took (`validation.ts`) over the texture's format, and naming it
 *  (`texture`, not enumerated). */
export function texture(descriptor: GPUTextureDescriptor, destroyed: Array<{ label?: string }>) {
  const [width, height, depthOrArrayLayers] = textureExtent(descriptor.size)
  const made: FakeTexture = Object.assign(descriptor, {
    label: untag(descriptor.label),
    width,
    height,
    depthOrArrayLayers,
    mipLevelCount: descriptor.mipLevelCount ?? 1,
    views: [],
    createView(view: GPUTextureViewDescriptor = {}) {
      view.format ??= made.format
      const seen = Object.defineProperty(view, 'texture', { value: made })
      made.views.push(seen)
      return seen
    },
    destroy: () => void destroyed.push(made),
  })
  // Its views and words not enumerable: a failing assert on a texture prints its descriptor alone.
  hideBacking(made, 'views', made.views)
  hideBacking(made, 'words', undefined)
  return made
}

/** `pipeline` with its `getBindGroupLayout`: the layout its group `i` reads. Not enumerable, so a
 *  pipeline compares to its descriptor as it was made. */
export const withGroups = <P extends object>(pipeline: P, layout: GPUPipelineLayout | 'auto') =>
  Object.defineProperty(pipeline, 'getBindGroupLayout', {
    value: (i: number) =>
      [...((layout as Partial<GPUPipelineLayoutDescriptor>)?.bindGroupLayouts ?? [])][i] ?? {},
    writable: true,
    configurable: true,
  })
