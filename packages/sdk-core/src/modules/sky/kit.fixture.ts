/** The sky's kit, in the core: what the tests and the fixtures outside the module read of it beyond
 *  its door — a part of the descriptor resolved alone (the backdrop, the clouds, the sky light) and
 *  a resolved sky at a quality. Test code (`*.fixture.ts`): only a test, a fixture, `bench/`,
 *  `scripts/` or `tests/` may import it (`check:module-borders`). */
export { resolveBackdrop } from './backdrop.ts'
export { resolveCloudPart } from './clouds.ts'
export { skyAtQuality } from './descriptor.ts'
export { resolveSkyLight } from './skyLight.ts'
