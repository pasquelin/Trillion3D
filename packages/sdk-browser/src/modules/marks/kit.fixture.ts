// The tyre marks' kit: what tests read of the module beyond its doors — its program, for the
// engine's shader texts (`gpu/core/engineShaders.fixture.ts`); its code loaded by its family, for
// the tests of its row of the pass slots; and a world's marks held under a scene, for the tests that
// drive vehicles through the physics' page side (`physics/vehicles/`).
import { families } from '../../session/host/families.ts'

export { markWgsl } from './markWgsl.ts'
export { holdMarkStore } from '../../../../sdk-core/src/modules/marks/ring/markStore.ts'

/** The marks' code, loaded by the `marks` family itself (`session/host/families.ts`), its loader
 *  taken as the kit loads, before a test serves the family its own (`servedFamily`): the code its
 *  entry names, so an entry moved turns the tests red. */
export const { load: loadMarkCode } = families.marks
