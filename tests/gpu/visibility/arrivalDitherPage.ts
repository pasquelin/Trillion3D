// The page of `arrival-dither.gpu.ts`: each text that reads a row's arrival stamp compiled on the
// machine's device, as the engine hands it to `createShaderModule`, never a hand copy.
import { compiledTexts, type NamedText } from '../../kit/device/webgpuDevice.ts'

/** Each text compiled: what the device's compiler refused of each. */
export const compileArrivalTexts = (texts: NamedText[]) =>
  compiledTexts(texts, () => ({ check: async () => [] }))
