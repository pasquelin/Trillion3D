// The hold of the translucent object shadows: the tuple a frame's masks are made of, compared value by value (`objectShadowHoldKey`, `objectShadowHeldDrawn`).
import type { ObjectShadowFrame } from '../../../modules/shadows/engine.ts'

/**
 * The key the held projection of the masks compares for this frame (`pagedShadowProjectionHold.ts`): the count of the times the frame's tuple moved, which is compared whole
 * (value by value, against the last one held, never reduced to a hash that can meet another's): whether the depth pass drew the atlases, the settings the subjects
 * were sized by, and for each subject its light, caster, place, fade, size, border, light frame and depth terms, and the slot it was given (atlas, corner) with
 * the atlas's side. The casters' and lights' transforms, the materials and the camera also move the projection's own revisions (scene, view), which the hold compares too.
 */
export function objectShadowHoldKey(frame: ObjectShadowFrame) {
  const n = walkHold(frame, frame.drawn)
  const { tuple } = frame.hold
  let moved = tuple.length !== n
  // Compared within the held tuple alone, the rest appended: a read past its end gave `undefined`,
  // and the comparison that once met it compared every value after as any value, each read of the
  // two lists made a new number of each fraction, at every image.
  const held = Math.min(tuple.length, n)
  for (let i = 0; i < held; i++)
    if (tuple[i] !== now[i]) {
      tuple[i] = now[i]!
      moved = true
    }
  for (let i = held; i < n; i++) tuple[i] = now[i]!
  if (tuple.length !== n) tuple.length = n
  if (moved) frame.hold.epoch++
  return frame.hold.epoch
}

/**
 * Whether the tuple the hold last kept is the one this frame has with its atlases drawn, asked without touching the hold (the epoch is not moved, nothing is written): the depth pass
 * that skips its redraw asks it before it knows whether it draws, so the one `objectShadowHoldKey` of the image is the projection's, taken once the draw is decided.
 */
export function objectShadowHeldDrawn(frame: ObjectShadowFrame) {
  const n = walkHold(frame, true)
  const { tuple } = frame.hold
  if (tuple.length !== n) return false
  for (let i = 0; i < n; i++) if (tuple[i] !== now[i]) return false
  return true
}

/** The values of a frame's tuple (`walkHold`), written by index and read at once: numbers alone,
 *  held from image to image. */
const now: number[] = []

/** The values of the frame's tuple, in order, written into `now` (the frame counted drawn or not as `drawn` says); how many. */
function walkHold(frame: ObjectShadowFrame, drawn: boolean) {
  let n = 0
  now[n++] = drawn ? 1 : 2
  now[n++] = frame.subjects.length
  const settings = frame.settings
  if (settings)
    for (const name in settings) now[n++] = Number(settings[name as keyof typeof settings])
  const { subjects, atlases } = frame
  for (let k = 0; k < subjects.length; k++) {
    const subject = subjects[k]!
    const p = subject.projection
    now[n++] = subject.lightId
    now[n++] = subject.primitiveId
    now[n++] = subject.place
    now[n++] = subject.fade
    now[n++] = p.resolutionX
    now[n++] = p.resolutionY
    now[n++] = p.border
    now[n++] = p.maxScreenPercent
    now[n++] = p.invMaxSubjectDepth
    now[n++] = p.fadeStart
    now[n++] = p.invFadeLength
    now[n++] = p.minSubjectZ
    now[n++] = p.maxSubjectZ
    now[n++] = p.directional ? 1 : 0
    for (let i = 0; i < 16; i++) now[n++] = p.translatedWorldToClipInner[i]!
    for (let i = 0; i < 3; i++) now[n++] = p.preShadowTranslation[i]!
    const slot = atlases.slots[k]
    now[n++] = slot ? slot.atlas : -1
    now[n++] = slot ? slot.x : -1
    now[n++] = slot ? slot.y : -1
    now[n++] = slot ? atlases.atlases[slot.atlas]!.side : 0
  }
  return n
}
