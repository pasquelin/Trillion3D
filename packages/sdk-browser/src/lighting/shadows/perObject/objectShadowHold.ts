// The hold of the translucent object shadows: the tuple a frame's masks are made of, compared value by value (`objectShadowHoldKey`, `objectShadowHeldDrawn`).
import type { ObjectShadowFrame } from '../../../modules/shadows/engine.ts'

/**
 * The key the held projection of the masks compares for this frame (`vsmProjectionHold.ts`): the count of the times the frame's tuple moved, which is compared whole
 * (value by value, against the last one held, never reduced to a hash that can meet another's): whether the depth pass drew the atlases, the settings the subjects
 * were sized by, and for each subject its light, caster, place, fade, size, border, light frame and depth terms, and the slot it was given (atlas, corner) with
 * the atlas's side. The casters' and lights' transforms, the materials and the camera also move the projection's own revisions (scene, view), which the hold compares too.
 */
export function objectShadowHoldKey(frame: ObjectShadowFrame) {
  const { tuple } = frame.hold
  let n = 0
  let moved = false
  walkHold(frame, frame.drawn, (value) => {
    if (tuple[n] !== value) {
      tuple[n] = value
      moved = true
    }
    n++
  })
  if (tuple.length !== n) {
    tuple.length = n
    moved = true
  }
  if (moved) frame.hold.epoch++
  return frame.hold.epoch
}

/**
 * Whether the tuple the hold last kept is the one this frame has with its atlases drawn, asked without touching the hold (the epoch is not moved, nothing is written): the depth pass
 * that skips its redraw asks it before it knows whether it draws, so the one `objectShadowHoldKey` of the image is the projection's, taken once the draw is decided.
 */
export function objectShadowHeldDrawn(frame: ObjectShadowFrame) {
  const { tuple } = frame.hold
  let n = 0
  let same = true
  walkHold(frame, true, (value) => {
    if (tuple[n] !== value) same = false
    n++
  })
  return same && tuple.length === n
}

/** The values of the frame's tuple, in order, given to `put` (the frame counted drawn or not as `drawn` says). */
function walkHold(frame: ObjectShadowFrame, drawn: boolean, put: (value: number) => void) {
  put(drawn ? 1 : 2)
  put(frame.subjects.length)
  const settings = frame.settings
  if (settings) for (const name in settings) put(Number(settings[name as keyof typeof settings]))
  frame.subjects.forEach((subject, k) => {
    const p = subject.projection
    put(subject.lightId)
    put(subject.primitiveId)
    put(subject.place)
    put(subject.fade)
    put(p.resolutionX)
    put(p.resolutionY)
    put(p.border)
    put(p.maxScreenPercent)
    put(p.invMaxSubjectDepth)
    put(p.fadeStart)
    put(p.invFadeLength)
    put(p.minSubjectZ)
    put(p.maxSubjectZ)
    put(p.directional ? 1 : 0)
    for (let i = 0; i < 16; i++) put(p.translatedWorldToClipInner[i]!)
    for (let i = 0; i < 3; i++) put(p.preShadowTranslation[i]!)
    const slot = frame.atlases.slots[k]
    put(slot ? slot.atlas : -1)
    put(slot ? slot.x : -1)
    put(slot ? slot.y : -1)
    put(slot ? frame.atlases.atlases[slot.atlas]!.side : 0)
  })
}
