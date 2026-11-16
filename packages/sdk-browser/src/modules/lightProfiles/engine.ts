/**
 * The light profiles' door to the renderer: the frame's step over their atlas — the files the
 * lights name asked, the atlas and the lights' slices brought up to date (`encodeLightProfiles`) —,
 * whether an image drawn meanwhile is drawn again (`lightProfilesWaiting`), what the programs that
 * read the profiles bind (`lightProfileResources`), the session's close (`releaseLightProfiles`),
 * the module's word — the lights the lit programs' key counts (`profiledLights`, none while it is
 * off) and the session's following of a turn (`followLightProfiles`) —, and the type of what a
 * frame holds of them. The profiles fill an atlas and draw no pass of their own: their code rides
 * with the renderer. A session reads the cache's profile files through
 * `file/engine.ts`, the stand-in and the atlas's debug view its format through `atlas/engine.ts`;
 * the read side every lit program binds — the bindings, the texts, the stand-in — stays the
 * lighting's (`lighting/lightProfile/`).
 */
export {
  encodeLightProfiles,
  followLightProfiles,
  lightProfileResources,
  lightProfilesWaiting,
  profiledLights,
  releaseLightProfiles,
  type LightProfileFrame,
} from './frame.ts'
