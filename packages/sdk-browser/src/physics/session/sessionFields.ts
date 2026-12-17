import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  checkHeightFieldRegion,
  type HeightFieldRegion,
  type HeightFieldWritten,
} from '../../../../sdk-core/src/physics/heightFieldRegion.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

/** What a body's height field was written over since its last send: the regions of its samples
 *  written (`heights`) and of its quads (`materials`), apart, none touching another. */
type Written = Record<HeightFieldWritten, HeightFieldRegion[]>

/** Whether regions `a` and `b` overlap or share an edge: their union then names no cell far from
 *  what was written. */
const touch = (a: HeightFieldRegion, b: HeightFieldRegion) =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.z <= b.z + b.depth && b.z <= a.z + a.depth

/** `into` grown over `region`. */
function grow(into: HeightFieldRegion, { x, z, width, depth }: HeightFieldRegion) {
  const x1 = Math.max(into.x + into.width, x + width),
    z1 = Math.max(into.z + into.depth, z + depth)
  into.x = Math.min(into.x, x)
  into.z = Math.min(into.z, z)
  into.width = x1 - into.x
  into.depth = z1 - into.z
}

/** `region` kept among `regions`: merged with every one it touches, those merged in turn with the
 *  ones they then touch, so that the regions kept stay apart. */
function add(regions: HeightFieldRegion[], region: HeightFieldRegion) {
  const merged = { ...region }
  for (let k = 0; k < regions.length;)
    if (touch(regions[k], merged)) {
      grow(merged, regions[k])
      regions[k] = regions[regions.length - 1]
      regions.pop()
      k = 0
    } else k++
  regions.push(merged)
}

/** Told a region refused as it was sent (`write`): the page's arrays hold there what no field
 *  can. */
type Refused = (error: EngineError) => void

const rethrow: Refused = (error) => {
  throw error
}

/**
 * The regions of height fields the page wrote since a frame last sent its commands
 * (`writeHeightField`), kept by body and by kind until a frame sends them to a ready worker
 * (`write`): writes that overlap or touch go as one region, the least that covers them, writes
 * apart as regions apart — two dabs at the ends of a large field send two dabs, never the field
 * between —; their values are read from the field's arrays as they hold then, and checked there
 * alone, once (`checkHeightFieldRegion`; the call checked its bounds only): a region holding a
 * height not finite or a rank of no material is not sent but refused (`refused`). A field written
 * in many pieces in one frame — a terrain painted band by band, layer after layer — sends its
 * ground once, never once a piece: the words a frame hands the module stay within its memory
 * (`memoryBytes`), and a write waits for the body made before it. A body out of the simulation by
 * then sends nothing: made again, it is made of its arrays as they hold.
 */
export function createPendingFields() {
  const kept = new Map<ObjectPhysics, Written>()
  return {
    /** `region` of `body`'s field written, `what` it wrote. */
    keep(body: ObjectPhysics, what: HeightFieldWritten, region: HeightFieldRegion) {
      let written = kept.get(body)
      if (!written) kept.set(body, (written = { heights: [], materials: [] }))
      add(written[what], region)
    },
    /** Every region kept, read from its body's field and checked, written to `writer` — one the
     *  field's arrays no longer hold as a field can told `refused` instead, naming the node of
     *  its body, read by its slot (`nodes`, the page's meshes by slot) —; none kept. */
    write(
      writer: CommandWriter,
      refused: Refused = rethrow,
      nodes: readonly (Object3D | null)[] = [],
    ) {
      for (const [body, written] of kept) {
        const field = body.shape
        if (!body._host || field?.type !== 'heightField') continue
        for (const what of ['heights', 'materials'] as const)
          for (const region of written[what]) {
            try {
              checkHeightFieldRegion(field, what, region)
            } catch (error) {
              const name = nodes[body._index]?.name
              refused(new EngineError('PHYSICS_FAILED', (error as Error).message, { name }))
              continue
            }
            const heights = what === 'heights'
            writer.heightFieldWrite(
              body._index,
              what,
              region,
              heights ? field.heights : field.quadMaterials,
              heights ? field.sampleCount : field.sampleCount - 1,
            )
          }
      }
      kept.clear()
    },
  }
}
