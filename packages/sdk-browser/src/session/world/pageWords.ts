import type { ModuleOption } from '../../../../sdk-core/src/modules/descriptor.ts'
import type { EngineModuleName } from '../../../../sdk-core/src/modules/table.ts'
import { worldPartsOf } from './session.ts'

/** What the page itself wrote on a world, its own layer, never what every source resolves to: a
 *  setting of the world's registry by its name, a module's word as the page wrote it. */
export interface PageWords {
  /** The page's own value of the registry's setting `name`; none where the page wrote none. */
  setting(name: string): unknown
  /** The page's own word on module `name` (`world.modules.set`); none where it wrote none. */
  module(name: EngineModuleName): ModuleOption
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
    setting: (name) => settings.heldBy(name as never, 'page'),
    module: (name) => parts.modules.page.word(name),
    gone: () => parts.state?.disposed === true,
  }
}
