// The played engine's own word on its joins (#1710): `settled` of the world's runtime
// (`session/world/readiness.ts`, `settledOf`), read from the checkout the page runs — another
// copy of the module knows none of its worlds.
import type * as Session from '../../../packages/sdk-browser/src/session/world/session.ts'
import type { Settles } from './programWait.ts'
import { engineModule } from './vanPoseProbe.ts'

/** Settles once `world`, made by the engine of `root`, has its joins through; `undefined` for an
 *  engine that says nothing of them: an older commit, a world its module does not know. */
export async function worldSettles(root: string, world: object): Promise<Settles | undefined> {
  const path = 'packages/sdk-browser/src/session/world/session.ts'
  const session = await engineModule<Partial<typeof Session>>(root, path).catch(() => null)
  const parts = session?.worldPartsOf?.(world as Parameters<typeof Session.worldPartsOf>[0])
  const runtime = parts?.runtime as { settled?: Settles } | undefined
  return typeof runtime?.settled === 'function' ? () => runtime.settled!() : undefined
}
