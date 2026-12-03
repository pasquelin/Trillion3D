/**
 * The virtual textures' hearing, a part with its door: whether every pixel of an image speaks
 * (`texturesHearEvery`, decided once an image at the frame's entry), the feedback word the shading's
 * uniforms carry (`imageFeedbackWord`), and whether the view still waits for the tiles its pixels
 * named (`texturesVerifying`, which the settling reads).
 */
export { imageFeedbackWord, texturesHearEvery, texturesVerifying } from './imageWord.ts'
