/**
 * The rectangle lights' pictures' door to the renderer: the frame's step over their atlas — the
 * slots followed with the lights that name a picture and the pictures the host registered, the
 * atlas packed, made and drawn, each light's lanes given its picture's place
 * (`encodeRectLightAtlas`) —, what a program that reads the pictures binds (`rectAtlasResources`),
 * the session's close (`releaseRectLightAtlas`), the words of the slots the atlas's debug view
 * uploads (`slotWords`), the module's word — the rectangles the lit programs' key counts
 * (`picturedRectLights`, none while it is off) and the session's following of a turn
 * (`followRectLightPictures`) — and the type of what a frame holds of them. The pictures fill an atlas
 * inside the lights' step and draw no pass of their own: their code rides with the renderer. The
 * read side every lit program binds whatever they do — the bindings, the stand-in, the read's text
 * —, the pictures the host registers and the atlas's debug view stay the lighting's
 * (`lighting/rectLightAtlas/`). The core reads the world's word through `world/engine.ts`.
 */
export {
  encodeRectLightAtlas,
  followRectLightPictures,
  picturedRectLights,
  rectAtlasResources,
  releaseRectLightAtlas,
  type RectLightAtlasFrame,
} from './frame.ts'
export { slotWords } from './slotData.ts'
