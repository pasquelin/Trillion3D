// The tests' GPU device (`./fakeDeviceCore.ts`) with the SDK module loaded on the main thread first,
// where Node, which has no \`Worker\`, cuts and reads the engine's pages.
import '../../../packages/sdk-browser/src/wasm/sdkWasm.fixture.ts'
export * from './fakeDeviceCore.ts'
