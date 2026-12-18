// The passes each frame of a world encoded, by the frame's place among those its engine recorded (`referenceWorld.ts`,
// `FrameProbe`): what a proof reads of the frame that drew the image shown (`shownFrame`, `mirrorResizePage.ts`). Keyed
// by the frame's place, not by the turns that drew it: a turn that recorded no frame shifts none of the next.

/** The labels `labels` gathers (`recordPassLabels`), filed by the place in `frames` of the frame they were encoded by:
 *  `before` runs before each frame is drawn, `end` once the last is. */
export function passesByFrame(frames: { readonly length: number }, labels: Set<string>) {
  const filed = new Map<number, Set<string>>()
  let at = -1
  const file = () => {
    // The frame drawn since the last call took the place `at`, where it recorded one.
    if (at >= 0 && frames.length > at) filed.set(at, new Set(labels))
  }
  return {
    before() {
      file()
      at = frames.length
      labels.clear()
    },
    end: file,
    /** The labels the frame at `place` encoded, none where it was not seen. */
    of: (place: number) => filed.get(place),
  }
}
