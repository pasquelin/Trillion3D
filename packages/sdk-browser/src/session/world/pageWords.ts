import type { ModuleOption } from '../../../../sdk-core/src/modules/descriptor.ts'
import type { EngineModuleName } from '../../../../sdk-core/src/modules/table.ts'
import type { RenderSettingSource } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import { worldPartsOf } from './session.ts'

/** What the page itself wrote on a world, its own layer, never what every source resolves to: a
 *  setting of the world's registry by its name, a module's word as the page wrote it, and how many
 *  times it wrote each; the same of another source on request (`source`). */
export interface PageWords {
  /** The page's own value of the registry's setting `name` (`source`'s); none where it wrote none. */
  setting(name: string, source?: RenderSettingSource): unknown
  /** The page's own word on module `name` (`world.modules.set`; `source`'s); none where it wrote
   *  none. */
  module(name: EngineModuleName, source?: RenderSettingSource): ModuleOption
  /** How many times the page wrote the setting `name`: each write counts, the same value too. */
  settingRevision(name: string): number
  /** How many times the page wrote module `name`: each write counts, the same word too. */
  moduleRevision(name: EngineModuleName): number
  /** Whether the world is disposed: it takes no word from then on, its settings refusing one. */
  gone(): boolean
}

/** The page's own words on `world` (`PageWords`), read from its parts: what a tool that writes at
 *  the page's priority keeps, to give it back as the page had it (the stats panel's systems). None
 *  for anything but a world `createWorld` made. */
export function pageWordsOf(world: unknown): PageWords | undefined {
  const parts = worldPartsOf(world)
  if (!parts) return undefined
  const { settings } = parts.switches
  return {
    setting: (name, source = 'page') => settings.heldBy(name as never, source),
    module: (name, source = 'page') => parts.modules.word(source, name),
    settingRevision: (name) => settings.revision(name as never, 'page'),
    moduleRevision: (name) => parts.modules.revision('page', name),
    gone: () => parts.state?.disposed === true,
  }
}
