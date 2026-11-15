import type { WorldSettings } from '../../../session/world/settings.ts'

/**
 * THE PATH TRACING MODULE'S WORD ON A WORLD'S VIEWS, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.pathTracingGate`), so
 * each reads it live (`pathTracingOn`): `drawn`, whether the world's views are drawn by the path
 * tracer — written in place by the module's life (`createSlotLife`), off before its first
 * start, as the module is by default. A session opened with none, a measurement's, reads its own
 * `pathTracing` setting instead.
 */
export interface PathTracingGate {
  drawn: boolean
}

/** A world's gate (`PathTracingGate`): no view drawn by the path tracer until the module starts. */
export const createPathTracingGate = (): PathTracingGate => ({ drawn: false })

/** What the page's word on the path tracing module is written through (`world.modules`'s own). */
interface PathTracingWords {
  set(name: 'pathTracing', on: boolean): void
  clear(name: 'pathTracing'): void
}

/**
 * The path tracer's existing switch made the page's word on its module, as `world.physics.enabled`
 * is the physics': the `pathTracing` setting the page writes into the world's registry
 * (`createWorld`'s `pathTracing`, `world.pathTracing`, the settings by name) written as the page's
 * word (`words`) — read once, as the world's options wrote it, then at each change of its value —,
 * and taken back with it: a page that no more holds the setting holds no word. One switch: the
 * frame reads the module's word alone (`PathTracingGate`), never the setting beside it.
 */
export function followPathTracingWord(
  settings: Pick<WorldSettings, 'get' | 'holds' | 'watch'>,
  words: PathTracingWords,
) {
  const follow = () => {
    if (settings.holds('pathTracing', 'page')) words.set('pathTracing', settings.get('pathTracing'))
    else words.clear('pathTracing')
  }
  follow()
  settings.watch('pathTracing', follow)
}
