// The texture caches and turns of a session as its tests drive them: work run at each wait for a
// picture's levels, and the turns of the layout asked so far run to their end.
import type { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** `run` before each wait of `caches` for a picture's levels (`ensureLevels`). */
export function beforeEnsureLevels(
  caches: Pick<ReturnType<typeof createTextureCaches>, 'ensureLevels'>,
  run: () => void,
) {
  const ensure = caches.ensureLevels.bind(caches)
  caches.ensureLevels = (...args) => (run(), ensure(...args))
}

/** The turns asked so far have run, each to its end, a turn asked at the end of one included. */
export async function turnsRun(rt: WebgpuPagesRuntime) {
  for (let turn = 0; turn < 4; turn++) {
    await rt.layout.growing?.catch(() => {})
    await turns(1)
  }
}
