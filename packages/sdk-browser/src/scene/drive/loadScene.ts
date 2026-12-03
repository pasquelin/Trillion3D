import { families } from '../../session/host/families.ts'
import type { loadPreparedScene as loadPrepared } from './scene.ts'

/**
 * `loadPreparedScene` (`scene.ts`), whose code is the `sceneDrive` family: fetched when the first
 * scene loads — a load callers already await — and asked again after a refusal (`onDemand.ts`).
 * The arguments and the result are the module's own.
 */
export async function loadPreparedScene(
  ...args: Parameters<typeof loadPrepared>
): Promise<Awaited<ReturnType<typeof loadPrepared>>> {
  const drive = await families.sceneDrive.load()
  return drive.loadPreparedScene(...args)
}
