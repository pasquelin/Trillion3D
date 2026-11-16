/**
 * The terrain's kit: what the tests outside the module read of it beyond its other doors — the
 * terrain node itself, made with no world, and a terrain framed by hand with no world
 * (`bareTerrain`). Test code (`*.fixture.ts`): no bundle and no production gate reads it, and only
 * a test, a fixture, `bench/`, `scripts/` or `tests/` may import it (`check:module-borders`).
 */
export { Terrain } from './terrain.ts'
export { bareTerrain } from './terrainFrame.fixture.ts'
