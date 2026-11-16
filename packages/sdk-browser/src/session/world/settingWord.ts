import type { WorldSettings } from './settings.ts'

/** The modules whose existing switch is a setting of their own name — the path tracer's
 *  `pathTracing`, the sampled lighting's `sampledLights` —, made the page's word on them. */
export type SettingWordModule = 'pathTracing' | 'sampledLights'

/** What the page's word on such a module is written through (`world.modules`'s own). */
interface SettingWords {
  set(name: SettingWordModule, on: boolean): void
  clear(name: SettingWordModule): void
}

/**
 * A module's existing switch made the page's word on it, as `world.physics.enabled` is the
 * physics': the setting `name` the page writes into the world's registry (`createWorld`'s options,
 * the world's accessor, the settings by name) written as the page's word (`words`) — read once, as
 * the world's options wrote it, then at each change of its value —, and taken back with it: a page
 * that no more holds the setting holds no word. One switch: the frame reads the module's word alone
 * (its gate, `SlotGate`), never the setting beside it.
 */
export function followSettingWord(
  settings: Pick<WorldSettings, 'get' | 'holds' | 'watch'>,
  words: SettingWords,
  name: SettingWordModule,
) {
  const follow = () => {
    if (settings.holds(name, 'page')) words.set(name, settings.get(name))
    else words.clear(name)
  }
  follow()
  settings.watch(name, follow)
}
