/**
 * The light functions' door to the renderer: the frame's step over their atlas — the materials'
 * programs asked at the frame's entry (`askLightFunctionPrograms`), the plan and the lamps' entries
 * written and the atlas drawn before the light buffer goes up (`encodeLightFunctions`) —, whether
 * an image drawn meanwhile is drawn again (`lightFunctionsWaiting`), what each consumer binds and
 * its revisions (`lightFunctionResources`, `lightFunctionRevision`, `lightFunctionContent`), the lamps the surface cache
 * evaluates apart from the atlas and its format and slot's detail (`standaloneLightFunctions`,
 * `markStandalonePending`, `lightFunctionFormatOf`, `lightFunctionSlotSize`), the lamps that wear
 * one (`wearing`), the module's word — the one reading every reader of a lamp's function shares
 * (`lightFunctionsDrawn`, the fog's sun function among them) and the session's following of a turn
 * (`followLightFunctions`) —, the session's close (`releaseLightFunctions`) and the types of what
 * a frame holds of them. Their code rides with the renderer: the atlas is drawn inside the lights'
 * step, and what the lit programs, the surface cache and the fog read whatever the module says —
 * the read and its stand-ins, the layout, the material graph's slot, maps and entries — stays the
 * lighting's (`lighting/lightFunction/`). The core reads the world's word through `world/engine.ts`.
 */
export {
  askLightFunctionPrograms,
  encodeLightFunctions,
  followLightFunctions,
  lightFunctionFormatOf,
  lightFunctionContent,
  lightFunctionResources,
  lightFunctionRevision,
  lightFunctionSlotSize,
  lightFunctionsDrawn,
  lightFunctionsWaiting,
  markStandalonePending,
  releaseLightFunctions,
  standaloneLightFunctions,
  wearing,
  type LightFunctionFrame,
  type StandaloneLight,
} from './frame.ts'
