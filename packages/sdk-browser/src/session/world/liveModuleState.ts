import type { ModuleState } from '../../../../sdk-core/src/modules/descriptor.ts'
import type { EngineModuleName } from '../../../../sdk-core/src/modules/table.ts'

/** A world's words on its modules as a call that needs one reads them (`world.modules`). */
type Words = { state(name: EngineModuleName): ModuleState }

/** The words of the worlds disposed: their manager reads every module off from then on, which no
 *  word can switch on again. */
const gone = new WeakSet<Words>()

/** The words `words` of a world being disposed (`createWorldModules`' `dispose`). */
export const wordsGone = (words: Words) => void gone.add(words)

/**
 * THE MODULE'S WORD A CALL THAT NEEDS IT READS — the one reader of the refusals of a module's calls
 * (`MODULE_OFF`: the terrain's makers, the glTF export, the foliage's surfaces and queries at once,
 * a ragdoll's fit, the world partition's page control): module `name`'s state in the world whose
 * words are `words`; none for no world, nor for a world disposed, whose modules read off with no
 * source to switch them on again. With none, nothing is refused: the call answers as it did before
 * its module, as for a scene of no world.
 */
export const liveModuleState = (
  words: Words | undefined,
  name: EngineModuleName,
): ModuleState | undefined => (words && !gone.has(words) ? words.state(name) : undefined)
