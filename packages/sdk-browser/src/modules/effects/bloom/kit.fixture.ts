/** The bloom's kit: its shaders' texts, its convolution's plan, kernel and programs, and the
 *  fixtures that run them on the CPU. */
export {
  convolvedBySum,
  f16,
  testKernel,
  texelGrid,
  transformed,
} from './bloom.fixture.ts'
export { BLOOM_COMPOSITE_WGSL, BLOOM_SETUP_WGSL } from './bloomWgsl.ts'
export { convolutionArriving, transformLineOf } from './convolution/convolutionPrograms.ts'
export { analyseKernel, applyConstants } from './convolution/kernelStats.ts'
export { planConvolution } from './convolution/plan.ts'
export { fftShader } from './convolution/fftWgsl.ts'
export { KERNEL_WGSL } from './convolution/kernelWgsl.ts'
export { CONVOLUTION_INPUT_WGSL } from './convolution/inputWgsl.ts'
