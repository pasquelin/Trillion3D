// A session of the lit quad whose cache carries hair strands (`frame/slots/passSlot.fixture.ts`,
// `litSession`): its reader of the strands' file reads as the session's does — once, kept until
// it is let go (`HairStrandsReader.forget`) — and counts its reads, each a groom of no group, which
// puts nothing on the GPU, unless the test gives its own strands or its own read; the strands are
// on where `on`. For the strands' pass slot's tests (`hairArrival.test.ts`, `hairRelease.test.ts`,
// `hairModule.test.ts`).
import type { HairStrands } from '../../../../sdk-core/src/hair/hairStrandsFile.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { litSession } from '../../frame/slots/passSlot.fixture.ts'

/** The session, the reads of its strands' file so far, and the page's word on the strands
 *  (`hairStrands`) written on its context by name; `context` over its own (a world's word on a
 *  module), `strands` what each read gives — or the read itself —, `limits` what its device grants
 *  beyond the lit quad's (`litSession`). */
export function groomSession(
  on = true,
  context: Partial<EngineContext> = {},
  strands: HairStrands | (() => Promise<HairStrands>) = { groups: [] },
  limits: Record<string, number> = {},
) {
  let reads = 0
  let reading: Promise<HairStrands> | undefined
  const read = typeof strands === 'function' ? strands : () => Promise.resolve(strands)
  const hairStrandsFile = Object.assign(
    () => {
      if (!reading) reads++
      return (reading ??= read())
    },
    { forget: () => void (reading = undefined) },
  )
  const session = litSession({ ...context, hairStrandsFile, hairStrands: on }, undefined, limits)
  const written = session.rt.context as unknown as Record<string, unknown>
  return {
    session,
    /** The reads of the strands' file the code asked: one at its first image that draws them, one
     *  more after each time the read was let go. */
    reads: () => reads,
    switchStrands: (value: boolean) => void (written.hairStrands = value),
  }
}
