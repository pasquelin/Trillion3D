import { CAUSE } from '../../diagnostic/why/names.ts'

/**
 * THE CAUSES A RESOURCE CHANGE HAS THAT ONLY THE IMAGE SHOWS (#1773): no ray of the bounce's probes meets what they change, so the light the
 * probes hold stands — a cut read back or frozen, the image's size and its targets, its clear colour, a capture whose turn has come, a wait
 * for the root cover. Each is named here because it was read to be so; every other cause, one added later among them, wakes the probes.
 */
export const IMAGE_CAUSES: ReadonlySet<number> = /* @__PURE__ */ new Set<number>([
  CAUSE.cutAdopted,
  CAUSE.cutFrozen,
  CAUSE.coverPending,
  CAUSE.renderScale,
  CAUSE.targetsResized,
  CAUSE.clearColor,
  CAUSE.captureDue,
])
