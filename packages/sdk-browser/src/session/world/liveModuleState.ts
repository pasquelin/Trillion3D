import { moduleOff, moduleOfWorldGone } from '../../../../sdk-core/src/contracts/errorCodes.ts'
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
 * THE ONE REFUSAL OF A MODULE'S CALL (`MODULE_OFF`): `call` refused while module `name` — or,
 * `part` named, that part of it — is off in the world whose words are `words`, naming how the
 * source that holds it off switches it on; refused for every module in a world disposed, whose
 * modules no word switches on again (`moduleOfWorldGone`): a call on it binds nothing to a world
 * gone. Nothing for no world — a scene whose world was disposed names none (`worldOfScene`) —: the
 * call answers as it did before its module. `runs`, for a call a page makes at every frame or
 * pointer move, is the module's word its life writes and reads allocation-free: true, the manager
 * is not asked — a world disposed runs no module —; false or unset, the manager says whether it is
 * off and who holds it so.
 */
export function refuseModuleOff(
  call: string,
  name: EngineModuleName,
  words: ModuleWords | undefined,
  runs = false,
  part?: string,
) {
  if (runs || !words) return
  if (gone.has(words)) throw moduleOfWorldGone(call, name)
  const state = words.state(name)
  if (!state.enabled) throw moduleOff(call, name, state.by)
  if (part !== undefined && state.parts[part] === false) throw moduleOff(call, name, state.by, part)
}

/**
 * THE ONE LOAD OF A MODULE'S FAMILY BY A CALL THAT NEEDS IT: `family`'s code, `refuse` — the call's
 * `refuseModuleOff` — run before it is asked, so an off module or a world disposed fetches nothing,
 * and again once it arrived, the module switched off or the world disposed meanwhile: what the code
 * would make then is never bound to a world that refuses it.
 */
export async function loadModuleFamily<M>(family: { load(): Promise<M> }, refuse: () => void) {
  refuse()
  const code = await family.load()
  refuse()
  return code
}
