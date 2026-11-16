// A session of the lit quad whose cache carries hair strands (`frame/slots/passSlot.fixture.ts`,
// `litSession`): its reader of the strands' file counts the reads the strands' code asks — each a
// groom of no group, which puts nothing on the GPU —, and the strands are on where `on`. For the
// strands' pass slot's tests (`hairArrival.test.ts`, `hairRelease.test.ts`).
import type { HairStrands } from '../../../../sdk-core/src/hair/hairStrandsFile.ts'
import { litSession } from '../../frame/slots/passSlot.fixture.ts'

/** The session, the reads of its strands' file so far, and the page's word on the strands
 *  (`hairStrands`) written on its context by name. */
export function groomSession(on = true) {
  let reads = 0
  const hairStrandsFile = () => {
    reads++
    return Promise.resolve<HairStrands>({ groups: [] })
  }
  const session = litSession({ hairStrandsFile, hairStrands: on })
  const context = session.rt.context as unknown as Record<string, unknown>
  return {
    session,
    /** The reads of the strands' file the code asked: one at its first image that draws them. */
    reads: () => reads,
    switchStrands: (value: boolean) => void (context.hairStrands = value),
  }
}
