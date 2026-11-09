import { animation as clips } from '../../../sdk-core/src/world/animation/family.ts'
import { camera as eyes } from '../../../sdk-core/src/world/camera/index.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type {
  CineCamera as CineCameraClass,
  CineCameraOptions,
} from '../../../sdk-core/src/world/camera/cine/cineCamera.ts'
import type { SequenceCurve } from '../../../sdk-core/src/world/sequence/curve.ts'
import type { CurveSpec } from '../../../sdk-core/src/world/sequence/keys.ts'
import type { Sequence, SequenceSpec } from '../../../sdk-core/src/world/sequence/sequenceTypes.ts'
import { families } from '../session/host/families.ts'

/** What the page's `animation` family adds to clips and mixers: sequences and their curves, whose
 *  code — the cinematics family — is fetched by the first of them. */
export interface SequenceCalls {
  /**
   * A sequence played under `root` (Unreal's Level Sequence and its player): its tracks compiled
   * against the objects they write, its head at its start, paused. Once it plays, the frames of the
   * world whose scene holds `root` move it.
   * @param root - The node, under a world's scene, whose world moves it; `world.scene` mostly.
   * @param spec - Its playback range and settings, and its tracks.
   * @returns The sequence.
   * @throws EngineError `INVALID_SEQUENCE`, naming what it cannot play.
   */
  sequence(root: Object3D, spec: SequenceSpec): Promise<Sequence>
  /**
   * A curve on its own, as a sequence's number track evaluates it: its value at any time and its
   * keys with their computed tangents, what an editor draws without evaluating anything itself.
   * @param spec - Its keys and extrapolations.
   * @returns The curve.
   * @throws EngineError `INVALID_SEQUENCE`, naming the key it refuses.
   */
  curve(spec: CurveSpec): Promise<SequenceCurve>
}

/** The `animation` family of the page: clips and mixers, and sequences (`SequenceCalls`). */
export const animation: typeof clips & SequenceCalls = {
  ...clips,
  sequence: async (root, spec) => (await families.cinematics.load()).createSequence(root, spec),
  curve: async (spec) => (await families.cinematics.load()).createCurve(spec),
}

/** A perspective camera with a lens and a film (`camera.cine`), Unreal's Cine Camera: its class,
 *  fetched with the cinematics family, never held by the core. */
export type CineCamera = CineCameraClass

/** What the page's `camera` family adds: a camera with a lens, fetched with the cinematics family. */
export interface CineCalls {
  /**
   * A perspective camera with a lens and a film (Unreal's Cine Camera): its focal length, aperture,
   * focus, filmback and lens limits carried by the camera, animatable, its field of view the film's
   * height through the lens, its depth of field pass, when given, handed the lens.
   * @param options - The lens fields, the focus method, the pass, the near and far planes.
   * @returns The camera.
   * @throws TypeError naming a field out of its range.
   */
  cine(options?: CineCameraOptions): Promise<CineCamera>
}

/** The `camera` family of the page: cameras, and the cine camera (`CineCalls`). */
export const camera: typeof eyes & CineCalls = {
  ...eyes,
  cine: async (options) => new (await families.cinematics.load()).CineCamera(options),
}
