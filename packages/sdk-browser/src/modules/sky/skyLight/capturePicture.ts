import { sameHeld, type SkyLightBackdrop, type SkyLightInputs } from './captureInputs.ts'
import { followCapped } from './captureFilter.ts'
import { encodeRealTime, type FaceDrawer } from './captureRealTime.ts'
import { copyFaces, cubemapPipelinesOf, type CubemapHolds } from './cubemapCopy.ts'
import { cubemapKey } from './cubemapKey.ts'
import { newCaptureState, oweCubes } from './schedule.ts'
import type { SkyLightTargets } from './targets.ts'

/** The faces of `h`'s picture copied as the real-time capture draws its sky: its clouds' step copies
 *  nothing. One a holder, told the picture of the frame. */
const drawers = new WeakMap<CubemapHolds, FaceDrawer & { picture?: SkyLightBackdrop }>()

function drawerOf(h: CubemapHolds) {
  let drawer = drawers.get(h)
  if (!drawer) {
    const made: FaceDrawer & { picture?: SkyLightBackdrop } = {
      draw(encoder, t, first, end, withSky, _withClouds, input) {
        if (withSky) copyFaces(h, encoder, t, input, made.picture!, h.shared.pipelines!, first, end)
      },
    }
    drawers.set(h, (drawer = made))
  }
  return drawer
}

/**
 * THE CUBE OF THE SKY MODULE'S BACKDROP, a specified cubemap given no cube taking its picture in its
 * place: made on the real-time capture's steps (`encodeRealTime`, `schedule.ts`: one state machine),
 * the faces copied where it draws its sky, at 1, the intensity carried by the light's colour
 * (`skyLightColorScale`). Another picture, turn, side or lower hemisphere (`cubemapKey`) is made whole
 * in its frame and lands (`landed`: a light the rays have not read); a write of the same picture (its
 * version, `writeRows`: a still picture or a film's frame alike) is a change that owes the cubes that
 * show it — a barrier draws for it, never chasing a film's later frames (`cubesAwaited`) —, made over
 * the frames on the capture's slices while the ready one is read — sliced where the light asks it and
 * no blend reads the other cube —, and lands once the last of them is made: its light too is one the
 * rays have not read.
 * At rest nothing is done, nothing told. Whether its cube is read (`h.done`).
 */
export function encodePicture(
  h: CubemapHolds,
  encoder: GPUCommandEncoder,
  t: SkyLightTargets,
  input: SkyLightInputs,
  picture: SkyLightBackdrop,
) {
  const { shared } = h
  const made = cubemapPipelinesOf(shared)
  if (!made.copyPanorama.ask().ready) return
  const key = cubemapKey(picture.view, picture.turn, t, input, 1)
  const landing = !sameHeld(h.key, key) || !h.sliced
  if (landing) {
    h.key = key
    h.sliced = newCaptureState()
  } else if (h.version !== picture.version) oweCubes(h.sliced!, 'change')
  h.version = picture.version
  const state = h.sliced!
  if (state.complete && state.owed === 0) {
    // A blend's other cube took the captured one: this one is made again to be summed under the cap of now.
    if (!shared.filters.capped?.owes(h.w)) return
    if (followCapped(shared.filters, encoder, t, state.ready)) return shared.landed()
    oweCubes(state, 'change')
  }
  const owing = state.owed > 0
  const drawer = drawerOf(h)
  drawer.picture = picture
  const timeSlice = input.part.quality.skyLightTimeSlicing && !input.blend
  encodeRealTime(shared.filters, drawer, state, encoder, t, input, timeSlice)
  h.done = state.complete
  // Another picture, or a write of it whose owed cubes are all made: the cube read shows it whole.
  if (landing || (owing && state.owed === 0)) shared.landed()
}
