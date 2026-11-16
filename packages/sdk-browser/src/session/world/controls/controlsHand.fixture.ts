// `world.controls` over a floor's physics, for the tests of what an avatar taken in hand and let go of
// is told, and of where the controls go back (`controlsLetGo.test.ts`, `controlsLost.test.ts`).
import './avatarFamily.fixture.ts'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { CharacterSettings } from '../../../../../sdk-core/src/collision/characterSettings.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { floorPhysics } from '../characterSource.fixture.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'
import type { CharacterSource } from './controlTargets.ts'
import type { Avatar } from '../../../modules/avatar/engine.ts'

/** `world.controls` of `kind` over the camera `view.camera` names and a floor's physics — `extra`
 *  joined to it —, each character body it makes and each frame it asks counted (`made`), what an
 *  avatar's callback threw kept (`reported`); `frame()` runs one of the world's frames at 60 Hz,
 *  `surface.listeners()` counts what is left listening on the canvas. */
export function handWorld(
  kind: 'orbit' | 'character' = 'orbit',
  extra: Partial<CharacterSource> = {},
) {
  const view = { camera: new Camera('perspective') },
    made = { bodies: 0, frames: 0 },
    reported: unknown[] = []
  view.camera.position.set(0, 2, 5)
  const floor = floorPhysics(),
    make = floor.body()!
  // One factory, as the world's physics hands while it runs: each body it makes counted.
  const counted = (settings: CharacterSettings) => (made.bodies++, make(settings))
  const physics = { ...floor, body: () => counted, ...extra }
  const surface = fixtureSurface(400)
  const controls = worldControlsHandle(
    kind,
    () => view.camera,
    surface.element,
    () => void made.frames++,
    physics,
    () => null,
    (error) => void reported.push(error),
  )
  const loop = controlsLoop(controls)
  const frame = () => {
    loop.update(1 / 60)
    loop.place?.()
  }
  return { view, controls, loop, frame, made, surface, reported }
}

/** A node in a world: what is added under it is in that world, and leaves it once taken out. */
export function linked() {
  const scene = new Object3D()
  scene._link = { pose() {}, structure() {}, content() {}, posed() {} } as never
  return scene
}

/** An avatar named `name` whose possession and release are written to `heard`; `unpossessed` runs
 *  after its release is written. */
export function told(heard: string[], name: string, unpossessed?: () => void): Avatar {
  return {
    body: new Object3D(),
    onPossessed: () => void heard.push(`${name}+`),
    onUnpossessed: () => (heard.push(`${name}-`), unpossessed?.()),
  }
}

/** Avatars in `scene`, numbered from 1 as they are made (`made`), each 10 m along x from the one
 *  before and respawning the next from its `onUnpossessed` (`possess`); more than `cap` is a loop
 *  that never ends, refused. */
export function respawning(
  scene: Object3D,
  possess: (avatar: Avatar) => void,
  heard: string[],
  cap = 200,
) {
  const made: Avatar[] = []
  const spawn = (): Avatar => {
    if (made.length === cap) throw new Error(`${cap} avatars respawned: a loop`)
    const avatar = told(heard, `P${made.length + 1}`, () => possess(spawn()))
    avatar.body.position.set(10 * made.length, 0, 0)
    scene.add(avatar.body)
    made.push(avatar)
    return avatar
  }
  return { spawn, made }
}
