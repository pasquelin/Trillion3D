import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { currentKeys } from '../../../../sdk-core/src/contracts/renamedNames.ts'
import type { WorldTarget } from './target.ts'
import { registerWorld } from './session.ts'
import type { WorldOptions } from './options.ts'
import { noticeEffectBudget } from '../../diagnostic/world/worldNotices.ts'
import { noVehicle } from './controls/controlTargets.ts'
import { noAvatar } from './controls/armChecks.ts'
import { checkFixedTimeStep } from '../interactiveOptions.ts'
import { checkQualityOptions } from './quality.ts'
import { worldParts, type HeadlessParts } from './worldParts.ts'
import { worldView, worldViewMethods } from './worldView.ts'
import { worldSettings } from './worldSettings.ts'
import { worldImageSettings, worldSceneSettings } from './worldFamilySettings.ts'
import { worldMethods } from './worldMethods.ts'

/** Creates a world: the scene, camera, engine and loop of one view, on the engine's one WebGPU
 * device (every world of the page shares it) or the page's own (`options.device`).
 * @param target - The canvas to draw into, an element to draw inside, or the ID of either.
 * @param options - How the world draws and listens; saying nothing is the normal case.
 * @example const world = createWorld('viewer', { controls: 'orbit' });
 * await world.scene.load('/cache/city/manifest.json'); */
export function createWorld(target: WorldTarget, options: WorldOptions = {}) {
  return openWorld(target, options)
}

/** `createWorld`'s world; a `headless` one draws and simulates nothing (`worldParts`): what
 *  `headless().createWorld` makes. One that `prepares` is a preparation's (`prepareEngine`): its
 *  image shown to none, its sessions none a world opens (`worldDrawing`). */
export function openWorld(
  target: WorldTarget,
  given: WorldOptions,
  headless?: HeadlessParts,
  prepares = false,
) {
  // An option written under the name it had before it was renamed is read under its new one.
  const options = currentKeys(given)
  // Refused before its device is asked; what refuses it later gives it back (`worldParts`). No
  // vehicle and no avatar is in hand before the world exists: refused here, before its physics starts.
  if (options.controls === 'vehicle') throw noVehicle()
  if (options.controls === 'avatar') throw noAvatar()
  checkFixedTimeStep(options.fixedTimeStep)
  checkQualityOptions(options.quality)
  const parts = worldParts(target, options, headless, prepares)
  const { canvas, frames, diagnostic, runtime } = parts
  const world = joined(
    worldView(parts),
    worldSettings(parts),
    worldSceneSettings(parts),
    worldImageSettings(parts),
    worldMethods(parts),
    worldViewMethods(parts),
  )
  parts.modules.bind(world)
  frames.add(noticeEffectBudget(world.budget, canvas, world.effects, diagnostic.notices))
  const access = {
    session: () => runtime.explorer,
    last: () => frames.last,
    awaitPages: () => world.awaitPages(),
    drawnFrom: runtime.drawnFrom,
    views: parts.views.sights,
    mainRect: parts.views.mainRect,
    parts,
  }
  registerWorld(world, access)
  return world
}

/** What `createWorld` returns: one view. */ export type World = ReturnType<typeof createWorld>
