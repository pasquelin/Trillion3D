// The cube captures' tests' shared pieces (`captureRedo.test.ts`, `captureRedoTurns.test.ts`,
// `captureMade.test.ts`, `captureCopyGroups.test.ts`, `capturePrograms.test.ts`,
// `captureRedoSame.test.ts`): a run of one hall, captures landed on a gated device, two made, the
// cameras each run asks, the times the cube the lighting reads was written, and an image drawn
// under a given look.
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { CUBE_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { resolveCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import type { SceneCaptureHost } from '../sky/kit.fixture.ts'
import { faceViewCamera } from '../sky/skyLight/engine.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { landCompiled } from '../../lighting/deferred/swapIn.fixture.ts'
import { createCubeCaptures, type CaptureRun } from './capture.ts'
import { touch, untouched } from './reach.ts'

export const settings = resolveSettings(CUBE_CAPTURE_RULES, {})
const near = settings.cubeCaptureNearPlane
export const hall = resolveCubeCapture({ id: 'hall', influenceRadius: 5 })
export const porch = resolveCubeCapture({
  id: 'porch',
  influenceRadius: 5,
  matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1],
})
export const run: CaptureRun = { revision: 1, captures: [hall, porch], settings }
/** A run of one hall, of the default reach. */
export const oneHall: CaptureRun = {
  revision: 1,
  captures: [resolveCubeCapture({ id: 'hall' })],
  settings,
}

/** A change in a box of a metre around `x` on the x axis. */
export function changedAt(x: number) {
  const t = untouched()
  touch(t, [x - 0.5, -0.5, -0.5, x + 0.5, 0.5, 0.5])
  return t
}

/** Captures on a gated device, their programs landed; what they tell written down in order, and
 *  their failures. */
export async function landedCaptures() {
  const gpu = gatedDevice()
  const told: string[] = []
  const failures: unknown[] = []
  /** The runs that made no cube with none due after them (`rested`). */
  const rests: boolean[] = []
  const captures = createCubeCaptures(gpu.device, {
    failed: (error) => void failures.push(error),
    landed: () => {},
    captured: () => void told.push('captured'),
    due: () => void told.push('due'),
    rested: () => void rests.push(captures.whole),
  })
  await landCompiled(gpu.land, gpu.device)
  return { gpu, captures, told, failures, rests }
}

/** Captures on a gated device, their programs landed, both made whole; what they tell, the cameras
 *  each run asks, and how many times the cube the lighting reads was written. */
export async function madeCaptures() {
  const { gpu, captures, told, failures } = await landedCaptures()
  const asked: Array<ReturnType<typeof faceViewCamera>[]> = []
  /** What the host refuses the next face with, none where it draws it. */
  const refuse = { next: undefined as string | undefined }
  const host: SceneCaptureHost = {
    captureHdrViews: async (job) => {
      const refusal = refuse.next
      refuse.next = undefined
      if (refusal) throw new Error(refusal)
      asked.push([...job.cameras] as (typeof asked)[number])
    },
  }
  for (let made = 0; made < 2; made++) {
    assert.equal(captures.due(run), true)
    await captures.run(host)
  }
  assert.equal(captures.made, 2)
  /** How many times the distances the lighting reads were written: one a capture made. */
  const written = () =>
    gpu.textureCopies.filter((c) => c.to.texture.label === 'Trillion3D cube capture distances')
      .length
  /** One image under the look `look`: the look, then the run it starts where one is due. */
  const image = async (look: CaptureRun = run) => {
    if (captures.due(look)) await captures.run(host)
  }
  assert.deepEqual(failures, [])
  told.length = 0
  asked.length = 0
  return { gpu, captures, told, failures, asked, written, image, refuse }
}

/** Whether `camera` is face `face`'s of a capture seen from `eye`. */
export const isFace = (camera: unknown, face: number, eye: readonly number[]) =>
  [...(camera as ReturnType<typeof faceViewCamera>).matrix.elements].join() ===
  [...faceViewCamera(face, eye, near).matrix.elements].join()

/** Each run's one camera of `asked` a face of the hall's capture, then of the porch's: the six
 *  faces of one, in their order, before the other's. */
export const assertFacesInTurn = (asked: readonly (readonly unknown[])[]) =>
  asked.forEach(([camera], at) =>
    assert.ok(isFace(camera, at % 6, at < 6 ? [0, 0, 0] : [10, 0, 0]), `run ${at}`),
  )
