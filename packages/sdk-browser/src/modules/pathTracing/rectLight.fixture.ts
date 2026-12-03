import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'

/** A rect light 2 by 1 at (0, 0, 5) facing −z, its width along x. */
export const rectLight = (id = 'rect'): SceneLight => ({
  id,
  kind: 'rect',
  position: [0, 0, 5],
  direction: [0, 0, -1],
  right: [1, 0, 0],
  size: [2, 1],
  color: [1, 1, 1],
  intensity: 1,
  range: 20,
  castsShadow: false,
})
