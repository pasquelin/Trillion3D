// The lamp the tests of the light patterns apart from the atlas ready (`standaloneMask.ts`): a spot
// whose blocks stand, its material's 32 bytes after the light's.
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { STANDALONE_LIGHT_BYTES } from '../../lightPattern/entries.ts'
import type { uploadStandalone } from './standaloneMask.ts'

const LAMP: SceneLight = {
  id: 'lamp',
  kind: 'spot',
  position: [0, 3, 0],
  direction: [0, -1, 0],
  outerConeAngle: 0.6,
  range: 10,
  color: [1, 1, 1],
  castsShadow: false,
}

/** The lights ready of a view whose one lamp is ready, as `uploadStandalone` takes them. */
export const lampReady = () =>
  [
    {
      light: { slot: 0, light: LAMP, material: {} },
      kernel: {},
      mapped: false,
      bytes: STANDALONE_LIGHT_BYTES + 32,
      material: new Uint8Array(32),
    },
  ] as unknown as Parameters<typeof uploadStandalone>[3]
