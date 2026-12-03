/**
 * THE STEPS OF THE CUBE WORK DONE OVER IMAGES on a device: a cube's faces put up as floats (`uploadCubeFloats`), its peak reduced
 * (`cubePeak`), a specified cubemap converted or written face by face (`convertSkyCubemap`, `writeSkyCubemapFaces`), the ambient chain
 * averaged and filtered (`advanceCubeBuild`). Each image that moves one of them on counts one step: a barrier draws on for that work
 * only while its images step it (`cubeStepsOwed`), so a kernel refused or a view that no longer follows the work ends its answer.
 */

/** The steps counted on each device. */
const steps = new WeakMap<GPUDevice, number>()

/** One step of cube work done on `device` this image. Allocation-free. */
export const noteCubeStep = (device: GPUDevice) =>
  void steps.set(device, (steps.get(device) ?? 0) + 1)

/** The steps of cube work done on `device` so far, none for no device. */
export const cubeStepsOf = (device: GPUDevice | undefined) => (device && steps.get(device)) || 0
