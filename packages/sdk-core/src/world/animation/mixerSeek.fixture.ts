// A skinned rig whose clip carries it forward at its feet, for the seeks of root motion: its
// bones, the walk, the same walk with its root bone held at its first key; a root its clips slide
// along, for the log of root motion and events (`mixerLog.ts`); and the world each runs in with the
// rich update (`mixerRich.ts`) on its way or arrived.
import { animation } from './family.ts'
import { Mixer, richUpdate, type Action } from './mixer.ts'
import { installRich } from './mixerRich.ts'
import { logOf } from './mixerLog.ts'
import type { Clip, ClipMoment, Track } from './clip.ts'
import { Object3D } from '../object/object3d.ts'
import type { Skeleton } from './skeleton.ts'

/** A model root; under it its feet (`Root`, the mixer's root bone), the hips, an arm. */
export type Rig = {
  scene: Object3D
  root: Object3D
  bones: Object3D[]
  skeleton: Skeleton
  mixer: Mixer
}

export function rig(names = ['Root', 'Hips', 'Arm']): Rig {
  const scene = new Object3D(),
    root = new Object3D(),
    bones = names.map((name) => Object.assign(new Object3D(), { name }))
  scene.add(root)
  root.add(bones[0])
  bones[0].add(bones[1])
  bones[1].add(bones[2])
  bones[1].position.set(0, 1, 0)
  bones[2].position.set(0.3, 0.4, 0)
  const mixer = new Mixer(root)
  mixer.rootBone = names[0]
  // Bound at rest: its palette is the identity until a bone moves.
  scene.updateMatrixWorld(true)
  return { scene, root, bones, skeleton: animation.skeleton(bones), mixer }
}

/** The four numbers of a turn of `angle` about `axis` (0 x, 1 y, 2 z). */
const turn = (axis: number, angle: number) => {
  const q = [0, 0, 0, Math.cos(angle / 2)]
  q[axis] = Math.sin(angle / 2)
  return q
}

/** The tracks of a one-second walk on bones named `names`: the feet carried two metres forward and
 *  a quarter turn round, the hips bobbing and leaning, the arm swinging. `held`, the feet's tracks
 *  stand at their first key. */
function walkTracks(names = ['Root', 'Hips', 'Arm'], held = false) {
  const [feet, hips, arm] = names,
    t3 = [0, 0.5, 1]
  return [
    animation.vectorTrack(
      `${feet}.position`,
      t3,
      held ? [0, 0, 0, 0, 0, 0, 0, 0, 0] : [0, 0, 0, 0.1, 0, 1, 0, 0, 2],
    ),
    animation.quaternionTrack(
      `${feet}.quaternion`,
      [0, 1],
      held ? [...turn(1, 0), ...turn(1, 0)] : [...turn(1, 0), ...turn(1, Math.PI / 2)],
    ),
    animation.vectorTrack(`${hips}.position`, t3, [0, 1, 0, 0, 0.9, 0.05, 0, 1, 0]),
    animation.quaternionTrack(`${hips}.quaternion`, t3, [
      ...turn(0, 0),
      ...turn(0, 0.3),
      ...turn(0, -0.1),
    ]),
    animation.quaternionTrack(`${arm}.quaternion`, [0, 1], [...turn(2, -0.6), ...turn(2, 0.8)]),
  ]
}
export const walk = animation.clip('walk', 1, walkTracks())
export const heldWalk = animation.clip('held walk', 1, walkTracks(undefined, true))

/** The action of `clip` on `rig`'s mixer, taking root motion. */
export const rootAction = ({ mixer }: Rig, clip: Clip) =>
  Object.assign(mixer.clipAction(clip), { rootMotion: true })

/** Every bone's position and quaternion, in order. */
export const pose = ({ bones }: Rig) =>
  bones.flatMap(({ position: p, quaternion: q }) => [p.x, p.y, p.z, q.x, q.y, q.z, q.w])

/** The pose of the held walk at `time` by `loop` (a repeat's end is its start), as a plain mixer
 *  seeks it. */
export function heldPose(time: number, loop: Action['loop'] = 'repeat') {
  const plain = rig()
  Object.assign(plain.mixer.clipAction(heldWalk), { loop }).seek(time)
  return pose(plain)
}

/** The rich update on its way: none installed, none asked, nothing fetched. */
export function onItsWay() {
  richUpdate.write = null
  richUpdate.asked = false
  richUpdate.fetch = null
}

/** `steps` played on a world `make` makes, whose rich update arrives ahead of step `arrive`
 *  (never: past the last), then on one that had it all along: what `read` reads of each after each
 *  step. */
export function lateAndLoadedOf<W, R>(
  make: () => W,
  read: (world: W) => R,
  steps: ((world: W) => void)[],
  arrive = steps.length,
) {
  const play = (late: boolean) => {
    if (late) onItsWay()
    else installRich()
    const world = make()
    return steps.map((step, at) => {
      if (late && at === arrive) installRich()
      step(world)
      return read(world)
    })
  }
  return { late: play(true), loaded: play(false) }
}

/** `lateAndLoadedOf` on a rig: each one's pose after each step. */
export const lateAndLoaded = (steps: ((rig: Rig) => void)[], arrive = steps.length) =>
  lateAndLoadedOf(rig, pose, steps, arrive)

/** A root in a scene, its bone `Root` the mixer's root bone, the mixer moving the root by the root
 *  motion it takes; what the actions' listeners told. */
export function slideRoot() {
  const scene = new Object3D(),
    root = new Object3D(),
    mixer = new Mixer(root),
    told: string[] = []
  scene.add(root)
  root.add(Object.assign(new Object3D(), { name: 'Root' }))
  mixer.rootBone = 'Root'
  mixer.applyRootMotion = true
  return { scene, root, mixer, told }
}
export type SlideRoot = ReturnType<typeof slideRoot>

/** The action on `on`'s mixer of a one-second clip `name` sliding `Root` along x `speed` metres,
 *  with `tracks` more, taking root motion; each of its `events` told by name into `on.told`. */
export function slideAction(
  on: SlideRoot,
  name: string,
  speed: number,
  events: ClipMoment[] = [],
  ...tracks: Track[]
) {
  const slide = animation.vectorTrack('Root.position', [0, 1], [0, 0, 0, speed, 0, 0]),
    action = on.mixer.clipAction(animation.clip(name, 1, [slide, ...tracks], { events }))
  action.rootMotion = true
  action.onEvent = (event) => on.told.push(event)
  return action
}

/** What `mixer` has logged for the rich update (`Mixer._log`): its records, headed groups. */
export const logged = (mixer: Mixer) => logOf(mixer)?.actions.length ?? 0

/** How many groups `mixer` has logged for the rich update. */
export const groupsOf = (mixer: Mixer) => logOf(mixer)?.groups ?? 0

/** Whether `mixer` is left nothing for the rich update: no log, no fade (`Mixer._pending`). */
export const drained = (mixer: Mixer) => mixer._log === undefined && !mixer._pending
