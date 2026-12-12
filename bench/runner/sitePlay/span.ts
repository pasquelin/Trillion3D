// A path's span on the world's clock, and whether an image falls in it: the one reading of it, which
// the cadence's figures (`numbers.ts`) and the load (`loading.ts`) both take.

/** A path's span on the world's clock (`TimeImage.atMs`), ms: from `fromAtMs`, before `toAtMs`. */
export interface Span {
  readonly fromAtMs: number
  readonly toAtMs: number
}

/** Whether the image at `atMs` on the world's clock falls in `span`. */
export const within = (atMs: number, { fromAtMs, toAtMs }: Span) =>
  atMs >= fromAtMs && atMs < toAtMs
