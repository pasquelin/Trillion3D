// What the controls do before the pawn family has come, as after: a possession taken at the call —
// its refusals thrown there, an arm written after it the pawn's —, its controller made once the
// family has come; an orbit page never fetches the family; the controls disposed before it comes,
// nothing made after. No fixture loads the family first, and no rejection is left unhandled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { families } from '../../host/families.ts'
import { frameFamilies } from '../../frameFamilies.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'
import { armOf } from './possession.ts'
import type { Pawn } from '../../../camera/pawn/pawn.ts'

/** `world.controls` of the orbit, its canvas counted for listeners, the frames it asks counted. */
function orbit() {
  const surface = fixtureSurface(400),
    asked = { frames: 0 }
  const controls = worldControlsHandle(
    'orbit',
    () => new Camera('perspective'),
    surface.element,
    () => void asked.frames++,
  )
  return { controls, surface, asked }
}

/** A pawn named `name` whose possession and release are written to `heard`. */
const told = (heard: string[], name: string): Pawn => ({
  body: new Object3D(),
  onPossessed: () => void heard.push(`${name}+`),
  onUnpossessed: () => void heard.push(`${name}-`),
})

/** The sequence a page runs: a pawn taken, the vehicle controls refused at the call, another pawn
 *  taken, an arm written; what it heard, what was thrown, what each arm holds. */
function sequence() {
  const { controls, asked } = orbit()
  const heard: string[] = [],
    a = told(heard, 'A'),
    b = told(heard, 'B')
  controls.possess(a)
  controls.armLength = 7
  const read = controls.armLength
  let thrown: unknown = null
  try {
    controls.kind = 'vehicle'
  } catch (error) {
    thrown = (error as { code: string }).code
  }
  controls.possess(b)
  controls.armLength = 5
  return {
    controls,
    asked,
    seen: { heard, thrown, read, kind: controls.kind, pawn: controls.pawn === b },
    arms: () => [armOf(a).armLength, armOf(b).armLength],
  }
}

test('before the pawn family as after: taken at the call, refused at the call, the arm the pawn’s; an orbit fetches nothing', async () => {
  const unhandled: unknown[] = []
  process.on('unhandledRejection', (error) => void unhandled.push(error))
  assert.equal(families.pawn.arrived, false)
  // An orbit page — and one that lets go of nothing, flies, or steers nothing — never fetches the
  // family.
  const plain = orbit()
  plain.controls.unpossess()
  plain.controls.kind = 'fly'
  plain.controls.kind = 'none'
  await families.pawn.settled()
  const plainLoop = controlsLoop(plain.controls)
  assert.deepEqual([families.pawn.arrived, frameFamilies({ pawns: plainLoop })], [false, []])
  // A target refused at the call.
  assert.throws(() => plain.controls.possess({ body: null } as never), { code: 'INVALID_PAWN' })
  // The family on its way: the possession taken at once, its controller waited for.
  const early = sequence()
  assert.deepEqual(early.seen, {
    heard: ['A+', 'A-', 'B+'],
    thrown: 'NO_VEHICLE',
    read: 7,
    kind: 'pawn',
    pawn: true,
  })
  assert.deepEqual(early.arms(), [7, 5], 'each arm written while its pawn was in hand')
  const pawns = controlsLoop(early.controls)
  assert.deepEqual(frameFamilies({ pawns }), ['pawn'], 'its frames wait for it')
  assert.deepEqual(frameFamilies({ pawns: plainLoop }), [], 'another world’s do not')
  plain.controls.dispose()
  // Disposed before it comes — a new camera followed from the pawn's `onUnpossessed` meanwhile —:
  // the pawn let go, nothing waited for nor made once it has; a refusal still thrown.
  const { controls: gone, surface, asked } = orbit()
  const heard: string[] = []
  gone.possess({ ...told(heard, 'G'), onUnpossessed: () => (heard.push('G-'), gone.follow()) })
  gone.dispose()
  assert.throws(() => (gone.kind = 'vehicle'), { code: 'NO_VEHICLE' })
  assert.deepEqual([heard, controlsLoop(gone).waiting], [['G+', 'G-'], false])
  const before = [early.asked.frames, asked.frames]
  await families.pawn.load()
  // Come, it asks a frame of the world that waits for it — none of the one disposed —, which makes
  // its controller.
  assert.deepEqual([early.asked.frames, asked.frames], [before[0] + 1, before[1]])
  controlsLoop(early.controls).update(1 / 60)
  assert.equal(pawns.waiting, false, 'its controller made: its frames wait for nothing')
  assert.equal(surface.listeners(), 0, 'nothing made after the dispose')
  // The family come, the same sequence gives the same.
  const late = sequence()
  assert.deepEqual(late.seen, early.seen)
  assert.deepEqual(late.arms(), early.arms())
  early.controls.dispose()
  late.controls.dispose()
  await new Promise((done) => setTimeout(done, 0))
  assert.deepEqual(unhandled, [])
})
