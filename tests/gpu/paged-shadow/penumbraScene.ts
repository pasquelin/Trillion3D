// A receiver in a wide sun penumbra, generated: a grating of opaque slats 0.1 wide and 0.3 apart,
// 2.8 above a receiver square, under a sun whose disk is 0.1 radian wide: from the receiver a slat's
// penumbra is 0.56 wide, nearly twice the period, so no point of it is lit or shaded whole. The
// receiver is opaque, or a blended surface, or absent; the slats may be taken away (`open`).
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import type { SceneLight } from '../../../packages/sdk-core/src/scene/light/contracts.ts'
import { batisseur, square } from '../../kit/device/sharedSceneProof.ts'
import type { PageSurface } from '../../../packages/sdk-browser/src/geometry/pages/surface.ts'

export type Receiver = 'opaque' | 'blend' | 'none'

/** The sun: nearly overhead, a disk of 0.1 radian. */
export const WIDE_SUN: SceneLight = {
  id: 'wide-sun',
  kind: 'directional',
  direction: [0.05, 0.02, -1],
  color: [1, 1, 1],
  intensity: 3,
  angularRadius: 0.1,
  castsShadow: true,
}

/** The receiver's plane, and the camera's height above it, looking straight down. */
const RECEIVER_Z = 0.2
const CAMERA_Z = 1
/** The pane's height: between the receiver and the camera. */
const PANE_Z = 0.5

/** The blended receiver. Only the forward lighting reads the shadow maps, and a material made in code is
 *  lit from the translucent light volume by default, so it names the forward one. */
export const blendReceiverSurface = (opacity = 1) =>
  G.standardSurface({
    color: 0xbbbbbb,
    roughness: 0.8,
    transparent: true,
    opacity,
    side: G.DOUBLE_SIDE,
    litFrom: 'lights',
  })

/** The penumbra scene of `receiver`, the slats taken away where `open`; with `receiverCasts` false, an opaque receiver casts nothing
 *  into the sun's maps, as a blended one never does (its clusters cast nothing: `renderCandidatesWgsl.ts`): the same casters, the
 *  same estimator, for the two receivers. With `floorLit` false the floor is unlit: it asks no page of the sun's maps (the marking
 *  leaves an unlit pixel out, `markingWgsl.ts`). Seen under a blended receiver, a lit floor asks the pages of its own footprint, wider
 *  than the receiver's (it lies further from the eye), which an opaque receiver hides: the rays of the two receivers then march maps
 *  of other pages (#1679). Unlit, the two scenes ask the receiver's pages alone. With `pane`, a thin blended pane stands between the eye
 *  and a blended receiver: the pane is then the front layer, whose suns' shadow is projected for it (`frontShadowWgsl.ts`), and the
 *  receiver's fragments trace their own. */
export function penumbraScene(
  receiver: Receiver,
  { open = false, half = 2, receiverCasts = true, floorLit = true, pane = false } = {},
) {
  const builder = batisseur()
  const add = squareAdder(builder)
  const grey = () => G.standardSurface({ color: 0xbbbbbb, roughness: 0.8, side: G.DOUBLE_SIDE })
  add(
    0,
    0,
    8,
    8,
    floorLit ? grey() : G.basicSurface({ color: 0xbbbbbb, side: G.DOUBLE_SIDE }),
    'exact-clusters',
  )
  if (!open) for (let x = -4.5; x <= 4.5; x += 0.3) add(3, x, 0.05, 8, grey(), 'exact-clusters')
  if (receiver === 'opaque')
    add(RECEIVER_Z, 0, half, half, grey(), 'exact-clusters').castShadow = receiverCasts
  if (receiver === 'blend')
    add(RECEIVER_Z, 0, half, half, blendReceiverSurface(), 'clustered-blend')
  if (pane) add(PANE_Z, 0, half, half, blendReceiverSurface(0.1), 'clustered-blend')
  return builder.fini()
}

/** The camera looking straight down at the receiver from `CAMERA_Z`. */
export function penumbraCamera(aspect = 1) {
  return G.aimed(G.perspectiveCamera(55, aspect, 0.05, 50), [0, 0, CAMERA_Z])
}

/** Adds to `builder` a square of surface `s`, at `x` and height `z`, `sx` by `sy`, drawn by `pass`: the planes the
 *  shadow proofs lay out. */
export const squareAdder =
  (builder: ReturnType<typeof batisseur>) =>
  (z: number, x: number, sx: number, sy: number, s: PageSurface, pass: string) => {
    const mesh = G.mesh(square(1), s)
    mesh.position.set(x, 0, z)
    mesh.scale.set(sx, sy, 1)
    builder.source.add(mesh)
    builder.add(mesh, pass, 1)
    return mesh
  }
