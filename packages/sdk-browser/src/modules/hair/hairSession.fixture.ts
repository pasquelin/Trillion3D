// A session of the lit quad whose cache carries hair strands (`frame/slots/passSlot.fixture.ts`,
// `litSession`): its reader of the strands' file counts the reads the strands' code asks — each a
// groom of no group, which puts nothing on the GPU, unless the test gives its own strands —, and
// the strands are on where `on`. For the strands' pass slot's tests (`hairArrival.test.ts`,
// `hairRelease.test.ts`, `hairModule.test.ts`).
import type { HairStrands } from '../../../../sdk-core/src/hair/hairStrandsFile.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { litSession } from '../../frame/slots/passSlot.fixture.ts'

/** The session, the reads of its strands' file so far, and the page's word on the strands
 *  (`hairStrands`) written on its context by name; `context` over its own (a world's word on a
 *  module), `strands` what each read gives, `limits` what its device grants beyond the lit quad's
 *  (`litSession`). */
export function groomSession(
  on = true,
  context: Partial<EngineContext> = {},
  strands: HairStrands = { groups: [] },
  limits: Record<string, number> = {},
) {
  let reads = 0
  const hairStrandsFile = () => {
    reads++
    return Promise.resolve(strands)
  }
  const session = litSession({ ...context, hairStrandsFile, hairStrands: on }, undefined, limits)
  const written = session.rt.context as unknown as Record<string, unknown>
  return {
    session,
    /** The reads of the strands' file the code asked: one at its first image that draws them. */
    reads: () => reads,
    switchStrands: (value: boolean) => void (written.hairStrands = value),
  }
}
