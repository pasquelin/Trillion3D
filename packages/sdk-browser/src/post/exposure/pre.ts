import { SRGB_LUMINANCE } from '../../../../math/src/color/color.ts'
import { litImageShown } from '../../frame/prepare/lit.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { filmSettings } from '../finish/settings.ts'
import type { HeldExposure } from '../../../../sdk-core/src/contracts/exposureManual.ts'
import { UNIT_EXPOSURE } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { heldExposureOf } from './applied.ts'
import { exposureMeasured, exposureSettings } from './frame.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { families } from '../../session/host/families.ts'
import { commitOnSubmit } from '../../gpu/core/frameRetire.ts'

/**
 * THE PRE-EXPOSURE OF AN IMAGE: the number every light the image holds is multiplied by as it is
 * written, so that the half floats it is stored in keep their range at any exposure, and that the
 * composition divides back out (`shown`, the exposure over it). It is the exposure of the image
 * before — the one the CPU knows, read once here: a fixed or a manual exposure (`heldExposureOf`),
 * else the meter's last readback — times the luminance of the scene colour tint and the local
 * exposure's mean gain, or the number `forcedPreExposure` names; 1 for a view that is not lit,
 * that shows raw values or that runs no post (a capture), and for every view with `preExposure` off.
 */
export interface PreExposure {
  /** The number every light of this image is multiplied by. */
  now: number
  /** The number of the image before submitted, which what is kept from it (the temporal pass's
   *  history, the fog volume, the clouds, the reflections' image) was written with: 1 before any. */
  previous: number
  /** The exposure the CPU knows over `now`: what the composition multiplies the image by until the
   *  GPU has measured the image's own (`encodeExposure`). */
  shown: number
  /** The exposure the CPU knows for this image, read once: every reader of the exposure outside
   *  the composition takes it from here. */
  exposure: number
  /** The exposure the engine holds without measuring it, none where the meter measures the image:
   *  the meter writes it into its exposure buffer (`ExposureMeter.hold`). */
  held: HeldExposure | undefined
}

/** The pre-exposure of a view that has begun none. */
const UNIT: PreExposure = Object.freeze({
  now: 1,
  previous: 1,
  shown: 1,
  exposure: 1,
  held: undefined,
})
/** The least pre-exposure: the product of an exposure and a tint stays above it. */
const LEAST = 1e-6

/** A view's pre-exposure: its image's (`PreExposure`), and the number of its last image submitted
 *  (`drawn`), which the next image's `previous` is — a frame dropped wrote nothing what is kept
 *  holds —, kept by `keep` once that image is submitted (`commitOnSubmit`); `standsIn`, whether the
 *  exposure held is the one of a measure whose code is not there yet (`heldThisImage`). */
type PreState = PreExposure & { drawn: number; keep: () => void; standsIn: boolean }
const states = new WeakMap<object, PreState>()

/** The pre-exposure state of the view keyed `key`, made at its first image. */
function stateOf(key: object) {
  const held = states.get(key)
  if (held) return held
  const state: PreState = {
    now: 1,
    previous: 1,
    shown: 1,
    exposure: 1,
    held: undefined,
    drawn: 1,
    standsIn: false,
    keep: () => void (state.drawn = state.now),
  }
  states.set(key, state)
  return state
}

/** The luminance of the scene colour tint, the working space's weights. */
function tintLuminance(rt: WebgpuPagesRuntime) {
  const film = filmSettings(rt)
  return (
    SRGB_LUMINANCE[0] * film.sceneColorTintRed +
    SRGB_LUMINANCE[1] * film.sceneColorTintGreen +
    SRGB_LUMINANCE[2] * film.sceneColorTintBlue
  )
}

/** The number this image is pre-exposed by: 1 where the setting is off or the view is not lit,
 *  shows raw values or runs no post; else the override, else the exposure `exposure` times the
 *  tint's luminance (held above 0.0001, as a tint of black would divide by zero) times the local
 *  exposure's mean gain, which only a measured image has (1 for a held exposure). */
function preExposureNow(rt: WebgpuPagesRuntime, { exposure, held }: PreExposure) {
  const settings = exposureSettings(rt)
  if (!settings.preExposure || !litImageShown(rt) || !rt.views.active.overrides.post) return 1
  if (settings.forcedPreExposure > 0) return Math.max(settings.forcedPreExposure, LEAST)
  const local = held ? 1 : (rt.gpu.exposure?.local ?? 1)
  return Math.max(exposure * Math.max(tintLuminance(rt), 1e-4) * local, LEAST)
}

/** The exposure held for this image (`heldExposureOf`). A view that comes to measure its exposure after
 *  images shown at one keeps that one while the measure's code is on its way — no round of it
 *  refused, which may never end: the stand-in is then held, as `heldExposureOf` says —, as while its programs
 *  compile (`PreExposure.shown`): the exposure that stands in for a measure is another number, and
 *  would light the image anew before the measure draws. A view that opens so has shown none. */
function heldThisImage(rt: WebgpuPagesRuntime, state: PreState) {
  const held = heldExposureOf(rt)
  const waits = !!held && exposureMeasured(rt)
  if (waits && !state.standsIn && rt.gpu.exposure?.last && !families.autoExposure.refused())
    return undefined
  state.standsIn = waits
  return held
}

/** How much brighter the pre-exposure `now` is than `before`, the one a history was written under (1 where either is nothing): the
 *  factor every history kept from an image before is brought to this image's pre-exposure by (`PreExposure.previous`). */
export const exposureChange = (now: number, before: number) =>
  now > 0 && before > 0 ? now / before : 1

/** The pre-exposure of the view's image: the one `beginPreExposure` fixed, 1 before it. */
export const preExposureOf = (rt: Pick<WebgpuPagesRuntime, 'gpu'>): PreExposure =>
  states.get(viewKey(rt.gpu)) ?? UNIT

/**
 * Fixes the pre-exposure of the image about to be encoded into `encoder`, once, before any pass
 * writes light: the image before is the last one submitted (`PreState.drawn`), and this one is,
 * once `encoder` is submitted. Every writer and every reader of what is kept reads it from
 * `preExposureOf` for the whole image.
 */
export function beginPreExposure(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder): PreExposure {
  const state = stateOf(viewKey(rt.gpu))
  state.previous = state.drawn
  // A reference's samples keep the pre-exposure and the exposure their first was drawn at (`ViewOverrides.mean`).
  if (rt.views.active.overrides.mean) return state
  state.held = heldThisImage(rt, state)
  state.exposure = state.held ? state.held.exposure : rt.gpu.exposure?.last || UNIT_EXPOSURE
  state.now = preExposureNow(rt, state)
  state.shown = state.exposure / state.now
  commitOnSubmit(encoder, state.keep)
  return state
}
