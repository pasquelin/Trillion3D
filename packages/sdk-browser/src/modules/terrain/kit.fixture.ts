/**
 * The terrain's kit: what the tests outside the module read of it beyond its other doors — the
 * terrain node itself, made with no world, a terrain framed by hand with no world
 * (`bareTerrain`), and the grass blades' seeding, raster, push field and shadows programs, for the engine's shader texts
 * (`gpu/core/engineShaders.fixture.ts`). Test code (`*.fixture.ts`): no bundle and no production gate reads it, and only
 * a test, a fixture, `bench/`, `scripts/` or `tests/` may import it (`check:module-borders`).
 */
export { Terrain } from './terrain.ts'
export { bareTerrain } from './terrainFrame.fixture.ts'
export { BLADE_ARGS_WGSL, BLADE_SEED_WGSL } from './grass/blades/seedWgsl.ts'
export { BLADE_DRAW_WGSL } from './grass/blades/bladeWgsl.ts'
export { pushUpdateWgsl } from './grass/blades/pushWgsl.ts'
export { BLADE_SHADOW_CELLS_WGSL, BLADE_SHADOW_PAGES_WGSL } from './grass/blades/shadowWgsl.ts'
