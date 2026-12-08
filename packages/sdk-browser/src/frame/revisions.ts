import { joined } from '../../../sdk-core/src/runtime/joined.ts'
import { setBit } from '../../../math/src/scalar/bits.ts'
import { ALL_ASKS, BECAUSE, type HoldAsks } from '../diagnostic/why/names.ts'
import { CAUSE_WORDS } from '../diagnostic/why/record.ts'

/**
 * The three revisions of a frame, and the witness that says whether the next frame can be held.
 *
 * Each counter is incremented at the origin of the change — where the scene, the view or the
 * resources are actually written — and never deduced from a walk: a walk to know whether to walk
 * costs what it claims to avoid. The three are separate because a frame's steps do not read the
 * same ones: a world box depends only on `scene` and `resources`, its screen rectangle on all three.
 */
export interface FrameRevisions {
  /** World matrices, materials, source geometry, lights: everything the scene carries. */
  scene: number
  /** Camera, projection, resolution and quality settings: everything the viewpoint carries. */
  view: number
  /** Page arrival or eviction, texture upload, residency, buffers. */
  resources: number
}

/** The revisions before any change; the frame gate's moves alone write them (`../gate/gateCore.ts`). */
export const createFrameRevisions = (): FrameRevisions => ({ scene: 1, view: 1, resources: 1 })

/** A view's noise clock before its first image (`FrameHold.noise`), and as a restart of a
 *  deterministic session's sequences finds it again (`restartImageSequences`). */
export const noiseClock = () => ({
  changed: true,
  lit: true,
  accumulating: false,
  anchor: 0,
  final: false,
  changedAt: -Infinity,
  sampleAt: 0,
  calmAt: -Infinity,
  /** The light's start the clock last saw (`noiseFrame`), the session's image, and the view's own
   *  image its noise counts from since: the one the light began on where this view drew it
   *  (`litBegunHere`), else its first image to see it lit (`beginNoiseImage`). The light's start is
   *  the session's, the clock's other numbers the view's (`run.viewImages`). */
  litAt: -Infinity,
  litFrom: 0,
})

/** The first revision of `revisions` that moved since `kept`, 0 the scene, 1 the view, 2 the
 *  resources (`BECAUSE.scene` on), -1 none. */
const firstMoved = (kept: FrameRevisions, revisions: FrameRevisions) =>
  kept.scene !== revisions.scene
    ? 0
    : kept.view !== revisions.view
      ? 1
      : kept.resources !== revisions.resources
        ? 2
        : -1

/** Why a keep leaves its hold unarmed (`BECAUSE`): the revisions `moved` since the frame kept
 *  before (`confirming`, the ordinary frame after a change), else the signature `sample` differs
 *  from the one `held` (`unstable`, a state that converges with no write announcing it); -1 it
 *  stands. */
function unarmedBy(moved: boolean, held: Float64Array, sample: Float64Array) {
  if (moved) return BECAUSE.confirming
  for (let i = 0; i < held.length; i++) if (held[i] !== sample[i]) return BECAUSE.unstable
  return -1
}

/** A view's camera moves, counted as frame entry reads them, and whether one came since its last
 *  image drawn (`cameraMoving`): what names an image drawn for the view (`drawnBecause`,
 *  `loop/hold.ts`). */
function cameraMoveCount() {
  // The moves read, and their count at the last image drawn, -1 before the first.
  let moves = 0,
    drawnAt = -1
  return {
    /** The frame entry read this view's camera moved: its pose, its projection or the viewport it
     *  is drawn at (`CAUSE.viewMoved`), or another camera or a cut its host asked (`cameraCut`,
     *  `enterFrame`). Never a view setting — the depth range or the quality threshold alone
     *  (`viewQuality`), a camera post-process, … — nor a break the engine asks itself (`cutView`,
     *  a mirror drawn, targets made, the main view placed at its size, …), which move the view
     *  revision alone; a place at a new size moves the viewport, read here. */
    cameraMoved() {
      moves++
    },
    /** An image of this view was drawn (`imageDrawn`), kept or not. */
    drawn() {
      drawnAt = moves
    },
    /** True when the camera moved since this view's last image drawn, false before the first. */
    get cameraMoving() {
      return drawnAt >= 0 && drawnAt !== moves
    },
  }
}

/**
 * Witness of a held frame: the three revisions of the last frame produced, and the signature of
 * what it produced.
 *
 * `stable` is true only after two consecutive frames whose revisions AND signature are identical.
 * That is the only honest way to cover states that converge from frame to frame without any write
 * announcing them — a cut read back a few frames late, pages landing.
 * Two frames that produced exactly the same work would produce an identical third; one alone
 * proves nothing.
 *
 * Nothing forgets this witness without saying why: what changes the frame increments the revision
 * that names what it changed, and `same` becomes false at the same time. `seenAt` is the count of
 * causes stamped when it is made (`WhyRecord.bumps`): its first image names none from before.
 */
export function createFrameHold(values: number, seenAt: number) {
  const held = new Float64Array(values)
  /** Where the caller writes the signature of the frame it has just produced. */
  const sample = new Float64Array(values)
  /** The causes of this view alone since the retained frame, one bit a cause (`cause`). */
  const causes = new Uint32Array(CAUSE_WORDS)
  // No frame retained: the three kept revisions are `-1`, which no counter reaches.
  const kept: FrameRevisions = { scene: -1, view: -1, resources: -1 }
  // Why the hold does not stand since its last keep (`unarmed`); whether `causes` holds a bit.
  let unarmed: number = BECAUSE.firstImage,
    caused = false
  const same = (revisions: FrameRevisions) => firstMoved(kept, revisions) < 0
  const hold = joined(cameraMoveCount(), {
    sample,
    causes,
    /** What the view's noise clock keeps from one image to the next (`frame/render/noiseFrame.ts`). */
    noise: noiseClock(),
    /** The terms and reasons asked: all, or `STANDING_ASKS` while the world's clock stands. */
    asks: ALL_ASKS as HoldAsks,
    /** True when the revisions have not moved since the retained frame. */
    same,
    /** The first revision that moved since the retained frame (`firstMoved`): asked only of a
     *  frame the hold draws. */
    firstMoved: (revisions: FrameRevisions) => firstMoved(kept, revisions),
    /** True when the last two retained frames produced exactly the same work. */
    get stable() {
      return unarmed < 0
    },
    /** Why the hold does not stand since its last keep (`BECAUSE`, -1 `stable`): it never kept a
     *  frame (`firstImage`), else `unarmedBy`. */
    get unarmed() {
      return unarmed
    },
    /** The causes stamped when this view's last image was recorded or its frame kept, or the hold
     *  made: the world's causes an image names are those stamped since, each on the first image of
     *  each view after it, with this view's own (`../diagnostic/why/image.ts`), which its keep
     *  clears. */
    seenAt,
    /** `cause` (`CAUSE`) arose for this view alone: its next image names it (`stampViewCause`). */
    cause(cause: number) {
      setBit(causes, cause)
      caused = true
    },
    /** Stores the frame that has just been produced: its revisions, its signature, and the causes
     *  stamped so far (`at`), those its drawing stamped among them; this view's own causes start
     *  again. */
    keep(revisions: FrameRevisions, at: number) {
      unarmed = unarmedBy(!same(revisions), held, sample)
      held.set(sample)
      kept.scene = revisions.scene
      kept.view = revisions.view
      kept.resources = revisions.resources
      hold.seenAt = at
      if (caused) causes.fill(0)
      caused = false
    },
  })
  return hold
}
