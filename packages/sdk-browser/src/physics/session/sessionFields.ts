import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type {
  HeightFieldRegion,
  HeightFieldWritten,
} from '../../../../sdk-core/src/physics/heightFieldRegion.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'

/** What a body's height field was written over since its last send: the span of its samples
 *  written (`heights`) and of its quads (`materials`), each `[x0, z0, x1, z1]`, the ends past
 *  the region; none for a kind not written. */
type Written = Record<HeightFieldWritten, number[] | null>

/** `span` grown over `region`; a new span for none. */
function grown(span: number[] | null, { x, z, width, depth }: HeightFieldRegion) {
  if (!span) return [x, z, x + width, z + depth]
  span[0] = Math.min(span[0], x)
  span[1] = Math.min(span[1], z)
  span[2] = Math.max(span[2], x + width)
  span[3] = Math.max(span[3], z + depth)
  return span
}

/**
 * The regions of height fields the page wrote since a frame last sent its commands
 * (`writeHeightField`), kept by body and by kind until a frame sends them to a ready worker
 * (`write`): each body's writes of one kind go as one region, the least that covers them, its
 * values read from the field's arrays as they hold then. A field written in many pieces in one
 * frame — a terrain painted band by band, layer after layer — sends its ground once, never once a
 * piece: the words a frame hands the module stay within its memory (`memoryBytes`), and a write
 * waits for the body made before it. A body out of the simulation by then sends nothing: made
 * again, it is made of its arrays as they hold.
 */
export function createPendingFields() {
  const kept = new Map<ObjectPhysics, Written>()
  return {
    /** `region` of `body`'s field written, `what` it wrote. */
    keep(body: ObjectPhysics, what: HeightFieldWritten, region: HeightFieldRegion) {
      let written = kept.get(body)
      if (!written) kept.set(body, (written = { heights: null, materials: null }))
      written[what] = grown(written[what], region)
    },
    /** Every region kept, read from its body's field, written to `writer`; none kept. */
    write(writer: CommandWriter) {
      for (const [body, written] of kept) {
        const field = body.shape
        if (!body._host || field?.type !== 'heightField') continue
        for (const what of ['heights', 'materials'] as const) {
          const span = written[what]
          if (!span) continue
          const heights = what === 'heights'
          writer.heightFieldWrite(
            body._index,
            what,
            { x: span[0], z: span[1], width: span[2] - span[0], depth: span[3] - span[1] },
            heights ? field.heights : field.quadMaterials,
            heights ? field.sampleCount : field.sampleCount - 1,
          )
        }
      }
      kept.clear()
    },
  }
}
