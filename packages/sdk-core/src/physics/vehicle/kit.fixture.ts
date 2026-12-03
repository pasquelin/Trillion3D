/** The vehicle part's kit, in the core: what the tests, the fixtures and the benches outside
 *  the module read of it beyond its doors — the machines' masses, the mass a test gives a body
 *  to drive as the machine does; a body with a wheel at each place (`rig`), a car's four (`FOUR`),
 *  a tracked hull's three a side (`HULL`), a ground under it (`ground`). Test code
 *  (`*.fixture.ts`): only a test, a fixture, `bench/`, `scripts/` or `tests/` may import it
 *  (`check:module-borders`). */
export { FOUR, ground, HULL, rig } from './vehicle.fixture.ts'
export { VEHICLE_MASSES } from './vehicleSpec.ts'
