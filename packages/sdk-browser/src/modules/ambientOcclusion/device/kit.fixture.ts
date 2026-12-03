// The ambient occlusion drawn on the kit's device, for the tests outside its folder: the runtime its
// own tests draw it in (`../occlusion.fixture.ts`), which loads the whole fake device — apart from
// the light kit (`../kit.fixture.ts`) the shader and table tests read.
export { occlusionRuntime } from '../occlusion.fixture.ts'
