/**
 * The light patterns' door to the renderer: the frame's step over their atlas — the materials'
 * programs asked at the frame's entry (`askLightPatternPrograms`), the plan and the lamps' entries
 * written and the atlas drawn before the light buffer goes up (`encodeLightPatterns`) —, whether
 * an image drawn meanwhile is drawn again (`lightPatternsWaiting`), what each consumer binds and
 * its revisions (`lightPatternResources`, `lightPatternRevision`, `lightPatternContent`), the lamps the surface atlas
 * evaluates apart from the atlas and its format and slot's detail (`standaloneLightPatterns`,
 * `markStandalonePending`, `lightPatternFormatOf`, `lightPatternSlotSize`), the lamps that wear
 * one (`wearing`), the module's word — the one reading every reader of a lamp's function shares
 * (`lightPatternsDrawn`, the fog's sun function among them) and the session's following of a turn
 * (`followLightPatterns`) —, the session's close (`releaseLightPatterns`) and the types of what
 * a frame holds of them. Their code rides with the renderer: the atlas is drawn inside the lights'
 * step, and what the lit programs, the surface atlas and the fog read whatever the module says —
 * the read and its stand-ins, the layout, the material graph's slot, maps and entries — stays the
 * lighting's (`lighting/lightPattern/`). The core reads the world's word through `world/engine.ts`.
 */
export {
  askLightPatternPrograms,
  encodeLightPatterns,
  followLightPatterns,
  lightPatternFormatOf,
  lightPatternLanding,
  lightPatternContent,
  lightPatternResources,
  lightPatternRevision,
  lightPatternSlotSize,
  lightPatternsDrawn,
  lightPatternsWaiting,
  markStandalonePending,
  releaseLightPatterns,
  standaloneLightPatterns,
  wearing,
  type LightPatternFrame,
  type StandaloneLight,
} from './frame.ts'
