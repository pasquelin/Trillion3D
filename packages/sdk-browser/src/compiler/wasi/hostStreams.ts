/**
 * The module's standard streams as the host keeps them (`compilerHost.ts`): the text of its output
 * and its errors handed on as it comes, its input fed line by line. The input's end, once fed, is
 * every reader's: a native standard input ends for all.
 */
import type { Streams } from './wasiFiles.ts'

/** The streams over `output`, which hears descriptor 1's and 2's text; `input` feeds a line, or
 *  `null` to end the input; `end` hands over what a stream left undecoded. */
export function hostStreams(output: (fd: 1 | 2, text: string) => void) {
  const decoders = { 1: new TextDecoder(), 2: new TextDecoder() }
  const inputs: (Uint8Array | null)[] = []
  // Every read waiting for bytes, woken together by the next ones.
  const waiting: (() => void)[] = []
  const streams: Streams = {
    write: (fd, bytes) => output(fd, decoders[fd].decode(bytes, { stream: true })),
    async read() {
      while (!inputs.length) await new Promise<void>((resolve) => waiting.push(resolve))
      // The end stays, read by every reader after it.
      return inputs[0] === null ? null : (inputs.shift() as Uint8Array)
    },
  }
  return {
    streams,
    input(line: string | null) {
      if (inputs.at(-1) === null) return
      inputs.push(line === null ? null : new TextEncoder().encode(line))
      for (const wake of waiting.splice(0)) wake()
    },
    end() {
      for (const fd of [1, 2] as const) output(fd, decoders[fd].decode())
    },
  }
}
