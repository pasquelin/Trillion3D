# Presentation

A session presents through its own canvas context; a world keeps its device across sessions, each
creating through its own handle (`gpu/core/sessionHandle.ts`, `gpu/core/deviceOwners.ts`,
`gpu/core/errorScope.ts`). Every world of a page draws on one device
([the internal session](the-internal-session.md#one-device-for-every-world)): each canvas is
configured with it, each world's sessions hold their own handles on it.

The composition writes the display colour and the canvas in one draw (two attachments) where
something reads the display colour, else the canvas alone (a pipeline compiled at the first such
frame; until then both are written), so the image is tone mapped once. A reader finding the display
colour left behind (`displayStale`: a capture, the host's image readback) has the pose drawn again
with it; a held frame the canvas lost draws instead of presenting. The image the canvas alone got is
composed again into the display colour, for a held frame or a read, from what it kept, the view's
own (`gpu.canvasOnly`, `freshDisplay`, `recompose`): the composer it was composed with, bound again
to the view's lit image and surfaces, its finishing, and the view's own copy of the view uniform —
the exposure, the curve, the sharpening, the alpha and raw switches the canvas got —, which the
composition onto the canvas alone reads, copied from the lighting's at that image (`viewUniformCopy`,
336 bytes on the GPU an image, nothing at rest); the tone table is baked again in the view's grade
where another was baked since. A view drawn since — placed on the canvas (`world.addView({ viewport
})`), a mirror's, a capture's face — lit the shared lighting and wrote its uniform with its own,
which change nothing of it. The display colour is the copy a
capture, a view placed at a rectangle of the canvas and an offscreen composition read; it stays
because the canvas cannot serve them (§ 21.2 and § 21.4 of the WebGPU specification).

- `getCurrentTexture()` gives the texture of the frame being drawn and it expires when the frame is
  presented ("Expire the current texture"). The drawing buffer outlives it, but the only way to write
  it again is a new `getCurrentTexture()`, which replaces the buffer ("Replace the drawing buffer": a
  blank one).
- So a GPU copy of what a frame presented, asked after the frame as a capture is, has no source on the
  canvas, and the canvas read as an external image (`copyExternalImageToTexture`, "other Web APIs")
  converts its colour as the implementation does, not bit for bit.
- A read of the canvas itself — a bitmap made of it, the canvas drawn into another — copies what its
  texture of the task holds, the one a submit wrote since the task took it; a task that took none
  reads a blank picture in the browser measured. A paced image goes on the canvas at its slot, a
  tick or more after its frame (`frame/loop/slot.ts`): its frame's task holds no texture of it —
  none, or the image before it, put there first at that tick. So the canvas's record tells a reader
  that follows it the number of each image put there and the clock of images of the world whose
  presenter put it, right after the submit that puts it there, in that task
  (`gpu/core/canvasRecord.ts` `followCanvasImages`), the number carried with the display's state to
  the slot (`gpu.displayImage`); an image drawn outside the loop's frames, an explicit render, is
  told by none once the image before it was counted (`NO_IMAGE`), else by the number the frame held
  empty before it left, which it takes (`frame/loop/imageNumber.ts` `composedImageNumber`). The
  stats panel's snap, series and record read each image of their world then, one put on the canvas
  with its frame at the end of its frame's task (`modules/stats/panel/capture.ts`).
- A view placed at a rectangle redraws its part each frame for the same reason (the buffer is
  replaced at each new texture).
- Adding `COPY_SRC` to the canvas's `usage` (§ 21.4, the default is `RENDER_ATTACHMENT` alone) changes
  none of this.
- A still view filling the canvas draws nothing again: the buffer keeps its pixels, dither included,
  until a texture is taken (`presenter.holds`, `frame/loop/hold.ts`).
- Sizing the canvas replaces its buffer too. So once it has shown an image, the presenter sizes it,
  with the image drawn over it in the same task (`gpu/core/drawingSize.ts`), and a held frame never
  presents targets granted meanwhile, which hold no image yet (`gpu.composedDisplay`, read by
  `freshDisplay`, `frame/io/displayRead.ts`). The targets of a new size are made in the frame that
  asks them. While the size keeps moving the session's own loop keeps them and the buffer, draws at
  the box's shape and lets the browser scale the buffer to the box
  (`frame/prepare/displayMoving.ts`).
