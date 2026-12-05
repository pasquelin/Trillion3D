import {
  cubeCaptureCentre,
  type ResolvedCubeCapture,
} from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import type { CubeCaptureSettings } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { cubeCaptureSide } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { reaches, type Touched } from './reach.ts'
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
}

/** What a capture no change reached holds. */
const UNTOUCHED = { stale: false, staleSince: 0, touchedAt: 0, seenAsked: 0 }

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
    if (!at || !reaches(capture, t, at.seen, captures)) continue
    at.touchedAt = look
    if (!at.stale) at.staleSince = look
    at.stale = true
  }
}

/** The capture made that a change reached longest ago (`staleSince`), the first of `captures` of
 *  those reached at the same look: a change that reaches every capture at every image starves none. */
function longestStale(held: Map<string, CaptureHeld>, captures: readonly ResolvedCubeCapture[]) {
  let oldest: ResolvedCubeCapture | undefined
  let since = Infinity
  for (const c of captures) {
    const at = held.get(c.id)
    if (at?.stale && at.done && at.staleSince < since) {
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
 *  (`firstDue`); else the one made that a change of the scene reached longest ago (`longestStale`), a face. None
 *  when none is due. */
export function nextToDraw(
  held: Map<string, CaptureHeld>,
  captures: readonly ResolvedCubeCapture[],
  settings: CubeCaptureSettings,
  skyDistance?: number,
  redoing?: string,
): NextDraw | undefined {
  const redone = redoing === undefined ? undefined : captures.find((c) => c.id === redoing)
  if (redone && held.get(redone.id)?.key === captureKey(redone, settings, skyDistance))
    return { capture: redone, whole: false }
  const first = firstDue(held, captures, settings, skyDistance)
  if (first) return { capture: first, whole: true }
  const reached = longestStale(held, captures)
  return reached && { capture: reached, whole: false }
}
