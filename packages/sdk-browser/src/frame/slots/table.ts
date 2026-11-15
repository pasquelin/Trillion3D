// THE PASS SLOTS' ONE TABLE: every drawing module's row (`PassSlot`), in the order rows that share a
// point are encoded in, fixed here whatever order their code arrives in. Each row comes from its
// module's light door; `./run.ts` reads it.
import { AMBIENT_OCCLUSION_SLOT } from '../../lighting/ao/engine.ts'
import { PATH_TRACING_SLOT } from '../../modules/pathTracing/engine.ts'
import { VOLUMES_SLOT } from '../../modules/volumes/engine.ts'
import type { PassSlot } from './passSlot.ts'

export const PASS_SLOTS: readonly PassSlot[] = [
  AMBIENT_OCCLUSION_SLOT,
  PATH_TRACING_SLOT,
  VOLUMES_SLOT,
]
