import type { SceneLightingView } from './contracts.ts'
import { type SceneEnvironment, validateSceneEnvironment } from '../core/environment.ts'
import { imageAloneMoved, skyEnvironmentMoved } from './environmentBlock.ts'
import { publish, type LightTable } from './storeTable.ts'

/**
 * THE WRITERS OF WHAT LIGHTS THE WHOLE SCENE AND IS NO ONE LIGHT'S (`store.ts`): the environment, the
 * air, the lighting view. Each moves the epoch and, where it carries light otherwise, the count a
 * reader that follows each light by its own revision reads beside it (`sceneWide`,
 * `sceneWideEpoch`).
 */

/** Sets the environment; whether it changed. */
export function setTableEnvironment(table: LightTable, next: SceneEnvironment) {
  // Same rule as `setLight`: an exposure reset as-is does not stale the frame.
  const held = table.environment.current
  const change = table.environment.set(validateSceneEnvironment(next))
  if (change === 'same') return false
  // The sharpening, the vignette, the fog: no light is carried otherwise.
  if (change === 'untransported') table.notTransport++
  // The cube captures draw the fog and the exposure some lights blend in, never what is laid on the
  // image after the lighting: the sharpening, the vignette, the curve (`imageAloneMoved`).
  if (!held || !imageAloneMoved(held, table.environment.current!)) table.sceneWide++
  table.suns.environmentChanged()
  publish(table, skyEnvironmentMoved(held, table.environment.current!))
  return true
}

/** What lights the whole scene and is no one light's moved: the epoch with it (`sceneWide`). */
export function moveSceneWide(table: LightTable) {
  table.epoch++
  table.sceneWide++
}

/** Sets what the host asks to see; whether it changed. */
export function setTableView(table: LightTable, next: SceneLightingView) {
  if (table.view === next) return false
  table.view = next
  moveSceneWide(table)
  // No capture of the sky reads the lighting view (`skyInputsEpoch`).
  table.notSky++
  return true
}

/** Turns the air on or off for the lights. */
export function setTableAir(table: LightTable, on: boolean) {
  if (on === table.airOn) return
  table.airOn = on
  table.suns.environmentChanged()
  moveSceneWide(table)
}
