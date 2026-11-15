import { PHYSICS_MODULE } from './physics/descriptor.ts'
import { SKY_MODULE } from './sky/descriptor.ts'
import { STATS_MODULE } from './stats/descriptor.ts'

/**
 * Every module of the engine, by its descriptor, in the order a world's manager registers them —
 * the order they start in when none requires another, and stop in reverse: the one list a world's
 * manager is built from (`session/world/worldModules.ts`), an editor's list of modules reads
 * (`world.modules.list()`) and the docs name (`docs/engine/modules.md`). A module is added here,
 * once its descriptor is declared in its own folder.
 */
export const ENGINE_MODULES = Object.freeze([SKY_MODULE, STATS_MODULE, PHYSICS_MODULE] as const)

/** The name of a module of the engine (`ENGINE_MODULES`). */
export type EngineModuleName = (typeof ENGINE_MODULES)[number]['name']
