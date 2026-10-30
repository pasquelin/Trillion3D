import { openEncoder } from './frameRetire.ts'

export const encoder = () => ({}) as GPUCommandEncoder
/** An encoder made and open on `device`, as an image part is. */
export const opened = (device: GPUDevice) => openEncoder(device, encoder)
