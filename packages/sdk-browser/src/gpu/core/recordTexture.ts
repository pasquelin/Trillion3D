import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { arrayView } from './textureViews.ts'
import { texelBytesOf } from './textureBytes.ts'
import { grownByCopy } from './tableGrowth.ts'

import {
  heldRecords,
  placeTexelAt,
  recordExtent,
  texelPieces,
  type PieceVisit,
  type RecordLayout,
} from './recordLayout.ts'

/** Makes a record texture's texture, `bytes` large, in place of `old` when it replaces one. */
export type TextureMaker = (
  descriptor: GPUTextureDescriptor,
  bytes: number,
  old?: GPUTexture,
) => GPUTexture

/** A record table's texture and what it holds: its extent, bytes, array view and capacity. */
type RecordTable = {
  texture: GPUTexture
  size: [number, number, number]
  held: number
  view: GPUTextureView
  capacity: number
}

/** A record table as it stands, and the one made beside it while a growth fills it (`growBeside`):
 *  `wrote` is told the bytes of the table's line each write covers. */
type Holder = {
  table: RecordTable
  beside?: { table: RecordTable; wrote: (offset: number, size: number) => void }
}

/** The texture of `count` records, made by `make` in place of `old` when it replaces one. */
const recordTableMaker =
  (layout: RecordLayout, usage: GPUTextureUsageFlags, bytes: number, make: TextureMaker) =>
  (count: number, old?: GPUTexture): RecordTable => {
    const size = recordExtent(layout, count),
      held = size[0] * size[1] * size[2] * bytes
    const texture = make({ label: layout.label, size, format: layout.format, usage }, held, old)
    return { texture, size, held, view: arrayView(texture), capacity: heldRecords(layout, size) }
  }

/** What a held write's or copy's descriptor names before its first and between two of them: no
 *  texture — one named past its write, or from the table's making, would be kept by the descriptor
 *  once a growth destroyed it (a table the GPU alone writes is never written by the host). */
const RELEASED = undefined as unknown as GPUTexture

/** The host's writes of a record table's texels: one write's descriptors are held and filled again
 *  at each piece, the queue reads them when called, so a write allocates nothing. */
function recordWriter(device: GPUDevice, layout: RecordLayout, bytes: number, holder: Holder) {
  const origin = [0, 0, 0],
    extent = [0, 0, 1],
    destination: GPUTexelCopyTextureInfo = { texture: RELEASED, origin },
    source: GPUTexelCopyBufferLayout = { offset: 0, bytesPerRow: 0 },
    none = new ArrayBuffer(0),
    sending = { data: none, dataOffset: 0, first: 0 }
  const send: PieceVisit = (x, y, layer, width, rows, first) => {
    origin[0] = x
    origin[1] = y
    origin[2] = layer
    extent[0] = width
    extent[1] = rows
    source.offset = sending.dataOffset + (first - sending.first) * bytes
    device.queue.writeTexture(destination, sending.data, source, extent)
  }
  /** Texels `[first, first + count)` of field `field` (`texelPieces`), `data` holding them from
   *  `dataOffset` bytes, one after the other. */
  const writeTexels = (
    field: string,
    first: number,
    count: number,
    data: ArrayBuffer,
    dataOffset: number,
  ) => {
    destination.texture = holder.table.texture
    source.bytesPerRow = (layout.fields[field] << layout.rowShift) * bytes
    sending.data = data
    sending.dataOffset = dataOffset
    sending.first = first
    texelPieces(layout, field, first, count, send)
    const { beside } = holder
    if (beside) {
      destination.texture = beside.table.texture
      texelPieces(layout, field, first, count, send)
      beside.wrote(first * bytes, count * bytes)
    }
    // The caller's bytes are not held past its write, nor the table's texture: a growth destroys it.
    sending.data = none
    destination.texture = RELEASED
  }
  /** Field `field` of the `count` records from `first`, `data` holding them from `dataOffset`
   *  bytes, each record's field after the other. */
  const write = (
    field: string,
    first: number,
    count: number,
    data: ArrayBuffer,
    dataOffset: number,
  ) => {
    const texels = layout.fields[field]
    writeTexels(field, first * texels, count * texels, data, dataOffset)
  }
  return { write, writeTexels }
}

/** The copies of a record table's texels (`copyTexels`): one copy's descriptors are held and filled
 *  again at each piece like a write's, the encoder reads them when called — a copy to other texels
 *  than its own (`from !== at`) its own two, nothing made per copy. */
function recordCopier(layout: RecordLayout, holder: { table: RecordTable }) {
  const origin = [0, 0, 0],
    extent = [0, 0, 1],
    copyFrom: GPUTexelCopyTextureInfo = { texture: RELEASED, origin },
    copyTo: GPUTexelCopyTextureInfo = { texture: RELEASED, origin }
  const sourceOrigin = [0, 0, 0],
    targetOrigin = [0, 0, 0],
    span = [0, 1, 1],
    copySource: GPUTexelCopyTextureInfo = { texture: RELEASED, origin: sourceOrigin },
    copyTarget: GPUTexelCopyTextureInfo = { texture: RELEASED, origin: targetOrigin }
  let copying: GPUCommandEncoder | undefined
  const copyPiece: PieceVisit = (x, y, layer, width, rows) => {
    origin[0] = x
    origin[1] = y
    origin[2] = layer
    extent[0] = width
    extent[1] = rows
    copying!.copyTextureToTexture(copyFrom, copyTo, extent)
  }
  /** Texels `[from, from + count)` of field `field` copied, in `encoder`, to texels from `at` of
   *  the same field of `to`, a table of the same layout: a row's run a copy — the same texels
   *  (`from === at`) the rectangles of a write (`texelPieces`), whole rows in one. */
  return (
    encoder: GPUCommandEncoder,
    to: { texture: GPUTexture },
    field: string,
    from: number,
    at: number,
    count: number,
  ) => {
    const { table } = holder
    if (from === at) {
      copyFrom.texture = table.texture
      copyTo.texture = to.texture
      copying = encoder
      texelPieces(layout, field, from, count, copyPiece)
      copying = undefined
      // Neither texture is held past its copy: a growth destroys a table's.
      copyFrom.texture = copyTo.texture = RELEASED
      return
    }
    copySource.texture = table.texture
    copyTarget.texture = to.texture
    for (let t = 0; t < count;) {
      const width = Math.min(
        count - t,
        placeTexelAt(layout, field, from + t, sourceOrigin),
        placeTexelAt(layout, field, at + t, targetOrigin),
      )
      span[0] = width
      encoder.copyTextureToTexture(copySource, copyTarget, span)
      t += width
    }
    copySource.texture = copyTarget.texture = RELEASED
  }
}

/**
 * A table that holds `wanted` records: this one, or one made larger — twice the last at
 * least, so a growth costs a constant a record —, its records copied once on the GPU and the
 * texture replaced retired, by the one growth's release (`grownByCopy`, whose order it
 * keeps). Whether it holds them: a growth its maker refuses keeps the table it had.
 */
function holdRecords(
  device: GPUDevice,
  layout: RecordLayout,
  holder: { table: RecordTable },
  made: ReturnType<typeof recordTableMaker>,
  wanted: number,
) {
  if (wanted <= holder.table.capacity) return true
  const old = holder.table
  try {
    holder.table = made(grownLength(old.capacity, wanted), old.texture)
  } catch {
    return false
  }
  grownByCopy(
    device,
    [old.texture],
    (encoder) =>
      encoder.copyTextureToTexture(
        { texture: old.texture },
        { texture: holder.table.texture },
        old.size,
      ),
    `${layout.label} growth`,
  )
  return true
}

/** Bytes of a table one step of a growth beside copies (`growBeside`). */
const COPY_BYTES = 1 << 23

/** The texels of `old` copied into the same ones of `into`, a command buffer of `COPY_BYTES` at most
 *  a step. */
function* copySteps(device: GPUDevice, label: string, old: RecordTable, into: RecordTable) {
  const [width, height, layers] = old.size,
    rows = Math.max(1, Math.floor(COPY_BYTES / (old.held / (height * layers))))
  for (let layer = 0; layer < layers; layer++)
    for (let y = 0; y < height; y += rows) {
      const origin = [0, y, layer]
      grownByCopy(
        device,
        [],
        (encoder) =>
          encoder.copyTextureToTexture(
            { texture: old.texture, origin },
            { texture: into.texture, origin },
            [width, Math.min(rows, height - y), 1],
          ),
        `${label} growth`,
      )
      yield
    }
}

/**
 * `holder`'s table made for `records` records beside the one in place, by `made`, for a growth that
 * no frame pays: `steps` copies the texels held, a piece at a time between the frames, while each
 * write of the host goes to both and is told to `wrote`; `put` then puts it in place, all it has to
 * hold written, and gives the texture replaced, the caller's to retire; `drop` lets it go instead.
 */
function growBeside(
  device: GPUDevice,
  label: string,
  holder: Holder,
  table: RecordTable,
  wrote: (offset: number, size: number) => void,
) {
  const old = holder.table
  holder.beside = { table, wrote }
  return {
    steps: () => copySteps(device, label, old, table),
    put() {
      holder.table = table
      holder.beside = undefined
      return old.texture
    },
    drop: () => void (holder.beside = undefined),
  }
}

/**
 * A record table made on `device` for `records` records — none still a row's worth —: its texture
 * and the view every pass binds (`2d-array`, whatever its layers), and the writes of the host — a
 * run of records' field from the bytes that hold it, or through a byte target (`target`), what the
 * cut's run writer sends (`../../geometry/dag/runWrites.ts`, `writeRanges`). `usage` is the texture's, the
 * caller's: a GPU writer adds `STORAGE_BINDING`, a table that grows (`hold`) `COPY_SRC`. `make`
 * creates it, `bytes` large: an owner's admission and ledger (`../../geometry/dag/resources.ts`).
 *
 * A table grows in place of a second one beside it (`hold`): made larger, the records it held
 * copied on the GPU once, submitted at once — behind every host write sent to it, ahead of any
 * command the frame's encoder holds, so it grows before that encoder records a GPU write to it —,
 * the one replaced retired after the frame that may name it (`grownByCopy`). Its texture and view
 * are then new: every group that binds it follows the view's identity
 * (`createWebgpuBindIdentity`). One too large for a frame to copy is made beside it instead, filled
 * between the frames (`growBeside`).
 */
export function createRecordTexture(
  device: GPUDevice,
  layout: RecordLayout,
  records: number,
  usage: GPUTextureUsageFlags,
  make: TextureMaker = (descriptor) => device.createTexture(descriptor),
) {
  const bytes = texelBytesOf(layout.format)
  const made = recordTableMaker(layout, usage, bytes, make)
  const holder: Holder = { table: made(records) }
  const { write, writeTexels } = recordWriter(device, layout, bytes, holder)
  const follow = () => {
    const grown = holder.table
    table.texture = grown.texture
    table.view = grown.view
    table.bytes = grown.held
    table.capacity = grown.capacity
  }
  // The table's texture, view, bytes and capacity in data fields, written again as it grows
  // (`hold`), never an accessor: one would make the object a dictionary.
  const table = {
    texture: holder.table.texture,
    view: holder.table.view,
    /** Bytes the texture holds. */
    bytes: holder.table.held,
    /** The records it holds: at least as many as asked, its last row's whole. */
    capacity: holder.table.capacity,
    write,
    writeTexels,
    /** Field `field` as a byte target: `size` bytes of `data` from `dataOffset`, at byte `offset` of
     *  the field's line of texels (`texelPieces`) — whole texels. */
    target(field: string) {
      return (offset: number, data: ArrayBuffer, dataOffset: number, size: number) =>
        writeTexels(field, offset / bytes, size / bytes, data, dataOffset)
    },
    hold(wanted: number) {
      try {
        return holdRecords(device, layout, holder, made, wanted)
      } finally {
        follow()
      }
    },
    /** The table made beside itself for `records` records (`growBeside`). */
    beside(records: number, make: TextureMaker, wrote: (offset: number, size: number) => void) {
      const wider = recordTableMaker(layout, usage, bytes, make)(records)
      const growth = growBeside(device, layout.label, holder, wider, wrote)
      return {
        ...growth,
        put() {
          const old = growth.put()
          follow()
          return old
        },
      }
    },
    copyTexels: recordCopier(layout, holder),
    destroy: () => holder.table.texture.destroy(),
  }
  return table
}
export type RecordTexture = ReturnType<typeof createRecordTexture>
