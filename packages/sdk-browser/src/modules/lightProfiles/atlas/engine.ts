/**
 * The light profiles' atlas door: the format the atlas is made in, which the stand-in a program binds
 * where the scene names no profile is made in too (`lighting/lightProfile/profileStandIn.ts`), and
 * what the atlas's debug view draws of it (`lighting/lightProfile/debug.ts`, the debug views' row).
 * A door of its own, apart from the frame's (`../engine.ts`): the frame's step binds that stand-in,
 * so a stand-in that read the frame's door would close a ring through it. The part's one file stands
 * at the module's root (`../profileAtlas.ts`) until the tree move joins it to this folder
 * (`check:module-borders`).
 */
export { PROFILE_ATLAS_FORMAT, type LightProfileDebugFigures } from '../profileAtlas.ts'
