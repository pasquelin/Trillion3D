// The engine's world (`./engineWorldCore.fixture.ts`) with the SDK module loaded on the main thread
// first: Node has no `Worker`, so a world's meshes are cut there, by the module.
import '../../wasm/sdkWasm.fixture.ts'
export * from './engineWorldCore.fixture.ts'
