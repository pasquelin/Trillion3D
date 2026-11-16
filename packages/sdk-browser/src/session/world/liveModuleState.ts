import { moduleOff } from '../../../../sdk-core/src/contracts/errorCodes.ts'
import type { ModuleState } from '../../../../sdk-core/src/modules/descriptor.ts'
import type { EngineModuleName } from '../../../../sdk-core/src/modules/table.ts'

/** A world's words on its modules as a call that needs one reads them (`world.modules`). */
export type ModuleWords = { state(name: EngineModuleName): ModuleState }

/** The words of the worlds disposed: their manager reads every module off from then on, which no
 *  word can switch on again. */
const gone = new WeakSet<ModuleWords>()

/** The words `words` of a world being disposed (`createWorldModules`' `dispose`). */
export const wordsGone = (words: ModuleWords) => void gone.add(words)

/**
 * @internal THE MODULE'S WORD A CALL THAT NEEDS IT READS — the one reader of the refusals of a module's calls
 * (`MODULE_OFF`: the terrain's makers, the glTF export, the foliage's surfaces and queries at once,
 * a ragdoll's fit, the world partition's page control): module `name`'s state in the world whose
 * words are `words`; none for no world, nor for a world disposed, whose modules read off with no
 * source to switch them on again. With none, nothing is refused: the call answers as it did before
 * its module, as for a scene of no world.
 */
export const liveModuleState = (
  words: ModuleWords | undefined,
  name: EngineModuleName,
): ModuleState | undefined => (words && !gone.has(words) ? words.state(name) : undefined)

/**
 * THE ONE REFUSAL OF A MODULE'S CALL (`MODULE_OFF`): `call` refused while module `name` — or, `part`
 * named, that part of it — is off in the world whose words are `words` (`liveModuleState`), naming
 * how the source that holds it off switches it on; nothing for no world nor a world disposed.
 * `runs`, for a call a page makes at every frame or pointer move, is the module's word its life
 * writes and reads allocation-free: true, the manager is not asked; false or unset, the manager says
 * whether it is off and who holds it so.
 */
export function refuseModuleOff(
  call: string,
  name: EngineModuleName,
  words: ModuleWords | undefined,
  runs = false,
  part?: string,
) {
  if (runs) return
  const state = liveModuleState(words, name)
  if (!state) return
  if (!state.enabled) throw moduleOff(call, name, state.by)
  if (part !== undefined && state.parts[part] === false) throw moduleOff(call, name, state.by, part)
}
