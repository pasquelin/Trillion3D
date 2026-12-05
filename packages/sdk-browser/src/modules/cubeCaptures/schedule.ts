import {
  cubeCaptureCentre,
  type ResolvedCubeCapture,
} from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import type { CubeCaptureSettings } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { cubeCaptureSide } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { reaches, untouched, type Touched } from './reach.ts'
import type { Seen } from './seen.ts'

/**
 * WHEN A CUBE CAPTURE IS CAPTURED. Pure: it decides, `capture.ts` draws. A capture is asked when it is added, when the point it is
 * captured from moves (its centre or its capture offset), when the settings that shape its faces change (the cube's side, the supersampling, the near
 * plane, the light patterns, the diffuse light's two switches, the sky light's distance threshold the faces fade out past), and when the host asks (`recapture`). A change of its brightness, its shape,
 * its radius or its transition changes no pixel of the cube and asks for none: the records are written again. A capture that is no longer
 * in the scene frees its layer of the array. A capture made is captured again by itself when a change of the scene may show in its cube
 * (`markReached`, `reach.ts`, `seen.ts`): an object or a light entering, leaving, moving or changing where it sees — through an opening
 * too —, or the sky light changing; it is then drawn a face per image (`nextToDraw`), its cube read as it was until the six are drawn.
 */

/** What a capture was made with: its key, and the layer of the array it is in. */
export interface CaptureHeld {
  key: string
  layer: number
  /** The cube of the layer holds this capture's key. */
  done: boolean
  /** A change of the scene reached it since it was last drawn: it is drawn again, a face per image. */
  stale: boolean
  /** The look of the scene (`markReached`'s `look`) it turned stale at, the oldest redone first, and
   *  the last that reached it: a drawing begun before that one left it stale (`settleDrawn`). */
  staleSince: number
  touchedAt: number
  /** What its cube saw (`seen.ts`), read back once made, and how many read-backs were asked: none
   *  till the first lands, its reach standing in (`reaches`). */
  seen?: Seen
  seenAsked: number
  /** What changed since its drawing began, until the sight of that drawing lands (`sightLanded`):
   *  looked at then with the sight it lands with, which the one before may not have seen; and how
   *  many drawings began, the number of the one it belongs to. */
  unseen?: Touched
  drawing: number
}

/** What a capture no change reached holds. */
const UNTOUCHED = { stale: false, staleSince: 0, touchedAt: 0, seenAsked: 0, drawing: 0 }

/** The boxes a drawing keeps of what changed meanwhile, past which it keeps the whole world. */
const UNSEEN_BOXES = 64

/** The drawing of `at` begins: what changes from now on is kept till its sight lands; its number. */
export function beginDrawing(at: CaptureHeld, look = 0): Begun {
  // A drawing before it whose sight has not landed keeps its changes here: drawn by this one, they
  // are looked at again with this one's sight, or with the reach if it is refused.
  at.unseen ??= untouched()
  return { look, drawing: ++at.drawing }
}

/** A drawing begun: the look it began at and its number (`CaptureHeld.drawing`). */
export interface Begun {
  readonly look: number
  readonly drawing: number
}

/** `at`, reached at look `look`: stale, behind those stale before it. */
function markStale(at: CaptureHeld, look: number) {
  at.touchedAt = look
  if (!at.stale) at.staleSince = look
  at.stale = true
}

/** The change `t` kept by the drawing under way of `at` (`beginDrawing`). */
function keepUnseen(at: CaptureHeld, t: Touched) {
  const kept = at.unseen
  if (!kept || kept.all) return
  if (t.all || kept.boxes.length + t.boxes.length > UNSEEN_BOXES * 6) kept.all = true
  else for (const bound of t.boxes) kept.boxes.push(bound)
}

/** The sight of drawing `drawing` of `capture`, held as `at`, landed at look `look` (`seenRead.ts`):
 *  kept, and, that drawing still the last begun, what changed while it was drawn and read back asks
 *  it again where it reaches by that sight (`reaches`, among `captures`), however the sight before
 *  saw it. A drawing begun since keeps its changes for its own sight. */
export function sightLanded(
  at: CaptureHeld,
  seen: Seen | undefined,
  look: number,
  capture: ResolvedCubeCapture,
  captures: readonly ResolvedCubeCapture[],
  drawing = at.drawing,
) {
  at.seen = seen
  if (drawing !== at.drawing) return
  const kept = at.unseen
  at.unseen = undefined
  if (kept && reaches(capture, kept, seen, captures)) markStale(at, look)
}

/** Drawing `drawing` of `capture`, held as `at`, refused for good at look `look`: what changed
 *  while it and the drawings before it whose sight never landed were drawn asks it again where it
 *  reaches by the sight it holds, else its reach (`reaches`, among `captures`). */
export function drawingRefused(
  at: CaptureHeld,
  look: number,
  capture: ResolvedCubeCapture,
  captures: readonly ResolvedCubeCapture[],
  drawing: number,
) {
  if (drawing !== at.drawing) return
  const kept = at.unseen
  at.unseen = undefined
  if (kept && reaches(capture, kept, at.seen, captures)) markStale(at, look)
}

/** `at` was drawn, its drawing begun at look `begun`: no longer stale, unless a change reached it
 *  since, which keeps it stale behind the captures waiting longer. */
export function settleDrawn(at: CaptureHeld, begun: number) {
  if (at.touchedAt <= begun) at.stale = false
  else at.staleSince = at.touchedAt
}

/** The point a capture is captured from, metres. */
export const captureEye = (capture: ResolvedCubeCapture) => {
  const c = cubeCaptureCentre(capture)
  return [
    c[0] + capture.captureOffset[0],
    c[1] + capture.captureOffset[1],
    c[2] + capture.captureOffset[2],
  ] as const
}

/** What a change of asks a capture of `capture` under `settings`. */
export const captureKey = (
  capture: ResolvedCubeCapture,
  settings: CubeCaptureSettings,
  skyDistance?: number,
) =>
  JSON.stringify([
    captureEye(capture),
    skyDistance,
    cubeCaptureSide(settings),
    settings.cubeCaptureSupersample,
    settings.cubeCaptureNearPlane,
    settings.cubeCaptureLightPatterns,
    settings.cubeCaptureDiffuse,
    settings.cubeCaptureDiffuseReference,
  ])

/**
 * The look at the scene's captures: the held ones forgotten when removed, a layer given to each new one (the lowest free), and the ones whose key
 * differs from the held key returned, in the order of `captures`. A held capture keeps showing its old cube while the new one is drawn.
 */
export function lookAtCaptures(
  held: Map<string, CaptureHeld>,
  captures: readonly ResolvedCubeCapture[],
  settings: CubeCaptureSettings,
  capacity: number,
  skyDistance?: number,
) {
  const names = new Set(captures.map((c) => c.id))
  for (const id of held.keys()) if (!names.has(id)) held.delete(id)
  const used = new Set([...held.values()].map((h) => h.layer))
  const due: ResolvedCubeCapture[] = []
  for (const capture of captures) {
    const key = captureKey(capture, settings, skyDistance)
    let at = held.get(capture.id)
    if (!at) {
      let layer = 0
      while (used.has(layer)) layer++
      if (layer >= capacity) continue
      used.add(layer)
      held.set(capture.id, (at = { key: '', layer, done: false, ...UNTOUCHED }))
    }
    if (at.key !== key) due.push(capture)
  }
  return due
}

/** The first of `captures` given a layer whose held key differs from its own (`lookAtCaptures`'
 *  order): the capture a run draws next; none when none is due. */
export const firstDue = (
  held: Map<string, CaptureHeld>,
  captures: readonly ResolvedCubeCapture[],
  settings: CubeCaptureSettings,
  skyDistance?: number,
) =>
  captures.find(
    (c) => held.has(c.id) && held.get(c.id)!.key !== captureKey(c, settings, skyDistance),
  )

/** The host asks every capture again. */
export function recaptureAll(held: Map<string, CaptureHeld>) {
  for (const h of held.values()) h.key = ''
}

/** The change `t`, seen at look `look`, reached each held capture of `captures` it may show in
 *  (`reaches`: its sight, else its reach grown to the box captures it meets): it is drawn again,
 *  after those stale before it. */
export function markReached(
  held: Map<string, CaptureHeld>,
  captures: readonly ResolvedCubeCapture[],
  t: Touched,
  look = 0,
) {
  for (const capture of captures) {
    const at = held.get(capture.id)
    if (!at) continue
    keepUnseen(at, t)
    if (reaches(capture, t, at.seen, captures)) markStale(at, look)
  }
}

/** The capture made, its key `current`, that a change reached longest ago (`staleSince`), the first of
 *  `captures` of those reached at the same look: a change that reaches every capture at every image
 *  starves none. */
function longestStale(
  held: Map<string, CaptureHeld>,
  captures: readonly ResolvedCubeCapture[],
  current: (capture: ResolvedCubeCapture) => boolean,
) {
  let oldest: ResolvedCubeCapture | undefined
  let since = Infinity
  for (const c of captures) {
    const at = held.get(c.id)
    if (at?.stale && at.done && at.staleSince < since && current(c)) {
      oldest = c
      since = at.staleSince
    }
  }
  return oldest
}

/** What a run draws: a capture, whole — its six faces in one run — or a face of it. */
export interface NextDraw {
  readonly capture: ResolvedCubeCapture
  readonly whole: boolean
}

/** What a run draws next: the capture being redone (`redoing`), a face, while its key holds — the six
 *  faces of one capture are drawn before another starts —; else the first whose key moved, whole
 *  (`firstDue`), and the one made that a change of the scene reached longest ago (`longestStale`), a
 *  face: the face first after a run drawn whole (`afterWhole`), so a capture whose point moves at
 *  every image starves no redo. None when none is due. */
export function nextToDraw(
  held: Map<string, CaptureHeld>,
  captures: readonly ResolvedCubeCapture[],
  settings: CubeCaptureSettings,
  skyDistance?: number,
  redoing?: string,
  afterWhole = false,
): NextDraw | undefined {
  const current = (c: ResolvedCubeCapture) =>
    held.get(c.id)?.key === captureKey(c, settings, skyDistance)
  const redone = redoing === undefined ? undefined : captures.find((c) => c.id === redoing)
  if (redone && current(redone)) return { capture: redone, whole: false }
  const reached = () => {
    const stale = longestStale(held, captures, current)
    return stale && { capture: stale, whole: false }
  }
  if (afterWhole) {
    const face = reached()
    if (face) return face
  }
  const first = firstDue(held, captures, settings, skyDistance)
  return first ? { capture: first, whole: true } : reached()
}
