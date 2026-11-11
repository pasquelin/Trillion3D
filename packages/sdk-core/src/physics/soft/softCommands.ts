import type { CommandWriter } from '../commands.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { BUILT_IN_FILTER, OP } from '../layout.ts'
import type { SoftRecord, SoftSettings } from './soft.ts'
import { SOFT_VERTEX_WORDS } from './softLayout.ts'

/** A soft body the compiler cooked (`physics.json`): its `SoftBodySharedSettings` in the module's binary
 *  state, scaled and holding its compliances, and its gas's pressure at rest (Pa, 0 without). */
interface CookedSoftRecord {
  cooked: Uint8Array
  pressure: number
}

/** A soft body as the SOFT command carries it (`softLayout.ts`). */
export interface SoftBodyRecord {
  /** The body's engine id: its slot and the slot's generation (`BODY_INDEX`). */
  id: number
  position: ArrayLike<number>
  quaternion: ArrayLike<number>
  /** The scale its vertices are simulated at; a cooked body's settings are already scaled, by the
   *  scale the cook was given, which this must repeat for its vertices to be written back. */
  scale: readonly [number, number, number]
  friction: number
  restitution: number
  gravityScale: number
  linearDamping: number
  /** The soft body's filter (`CommandWriter.filter`); left out, the moving physics body's. */
  filter?: number
  /** The engine id of the page's soft body this one replaces at another scale, which it goes on
   *  from (`softLayout.ts` SOFT_WORDS); none by default. */
  carries?: number
  /** Its compliances; a cooked body's are its settings' own. */
  settings: Pick<SoftSettings, 'stretch' | 'bend'>
  record: SoftRecord | CookedSoftRecord
}

/** What a cooked soft body's skin is held by at a new step: nothing, its pressure as cooked. */
const NO_HOLD: readonly number[] = [0, 0]
/** No whole word: the vertices' floats follow the hold's. */
const NO_WORDS: readonly number[] = []

/** Makes a soft body (`softLayout.ts` SOFT). */
export function writeSoft(writer: CommandWriter, body: SoftBodyRecord) {
  const { settings: s, record } = body
  const { vertices, indices, cooked, hold } =
    'cooked' in record
      ? { vertices: [], indices: [], cooked: record.cooked, hold: NO_HOLD }
      : {
          ...{ vertices: record.vertices, indices: record.indices, cooked: undefined },
          hold: [record.vertexMass, record.area],
        }
  const counts = [
    ...[vertices.length / SOFT_VERTEX_WORDS, indices.length, cooked?.length ?? 0],
    ...[body.carries ?? NO_INDEX, body.filter ?? BUILT_IN_FILTER.moving],
  ]
  writer.put(
    [OP.soft, body.id],
    [
      ...[...Array.from(body.position), ...Array.from(body.quaternion), ...body.scale],
      ...[body.friction, body.restitution, body.gravityScale, body.linearDamping],
      ...[s.stretch, s.bend, record.pressure],
    ],
  )
  writer.put(counts, hold)
  writer.put(NO_WORDS, vertices)
  writer.put(indices, [], cooked)
}
