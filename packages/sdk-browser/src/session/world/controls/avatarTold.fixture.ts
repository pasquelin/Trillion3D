// An avatar that writes what it is told, loading nothing: what the tests of possession share, those
// that load the avatar family first (`controlsHand.fixture.ts`) and the one that proves the controls
// before the family has come (`controlsHandsFamily.test.ts`).
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Avatar } from '../../../modules/avatar/engine.ts'

/** An avatar named `name` whose possession and release are written to `heard`; `unpossessed` runs
 *  after its release is written. */
export function told(heard: string[], name: string, unpossessed?: () => void): Avatar {
  return {
    body: new Object3D(),
    onPossessed: () => void heard.push(`${name}+`),
    onUnpossessed: () => (heard.push(`${name}-`), unpossessed?.()),
  }
}
