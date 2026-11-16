/** The motion blur's kit: its shaders' texts, the variant its programs start with, and the
 *  uniform its CPU runs read. */
export { classifyShader } from './classifyWgsl.ts'
export { gatherShader, scatterShader } from './dilateWgsl.ts'
export { filterShader } from './filterWgsl.ts'
export { flattenShader } from './flattenWgsl.ts'
export { filterTwoShader } from './weighTwoWgsl.ts'
export { BASE_VARIANT } from './motionBlurLayout.ts'
export { blurUniform } from './motionBlurRun.fixture.ts'
