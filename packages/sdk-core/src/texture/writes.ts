import type { Texture } from './contract.ts'
import { createWriteJournals } from '../runtime/writeJournals.ts'

/** THE WRITES OF TEXTURE RECORDS: a record's own write (`world/texture/texture.ts`) — its picture,
 *  sampling or placement — lands in every open journal (`createWriteJournals`). */
export const textureJournals = createWriteJournals<Texture>()

/** THE TEXTURE RECORDS DISPOSED (`world/texture/texture.ts`, `dispose`): what every device page
 *  holding one gives back, in every world. */
export const textureDisposals = createWriteJournals<Texture>()
