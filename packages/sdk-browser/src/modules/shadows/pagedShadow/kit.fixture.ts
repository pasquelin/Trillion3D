// The shadow maps' kit of the fixtures that hold the fake device — the raster recorded over it and
// the projection's kit —, apart from the shadows' kit (`../kit.fixture.ts`), which the light tests
// read without loading a device.
export { projectionKit } from './projection/projectionKit.fixture.ts'
export { recordingRaster } from './recordingRaster.fixture.ts'
