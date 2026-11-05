# Presentation

A session presents through its own canvas context; a world keeps its device across sessions, each
creating through its own handle (`gpu/core/sessionHandle.ts`, `gpu/core/deviceOwners.ts`,
`gpu/core/errorScope.ts`).

The composition writes the display colour and the canvas in one draw (two attachments) where
something reads the display colour, else the canvas alone (a pipeline compiled at the first such
frame; until then both are written), so the image is tone mapped once. A reader finding the display
colour left behind (`displayStale`: a capture, the host's image readback) has the pose drawn again
with it; a held frame the canvas lost draws instead of presenting. The display colour is the copy a
capture, a view placed at a rectangle of the canvas and an offscreen composition read; it stays
because the canvas cannot serve them (§ 21.2 and § 21.4 of the WebGPU specification).

- `getCurrentTexture()` gives the texture of the frame being drawn and it expires when the frame is
  presented ("Expire the current texture"). The drawing buffer outlives it, but the only way to write
  it again is a new `getCurrentTexture()`, which replaces the buffer ("Replace the drawing buffer": a
  blank one).
- So a GPU copy of what a frame presented, asked after the frame as a capture is, has no source on the
  canvas, and the canvas read as an external image (`copyExternalImageToTexture`, "other Web APIs")
  converts its colour as the implementation does, not bit for bit.
- A view placed at a rectangle redraws its part each frame for the same reason (the buffer is
  replaced at each new texture).
- Adding `COPY_SRC` to the canvas's `usage` (§ 21.4, the default is `RENDER_ATTACHMENT` alone) changes
  none of this.
- A still view filling the canvas draws nothing again: the buffer keeps its pixels, dither included,
  until a texture is taken (`presenter.holds`, `frame/loop/hold.ts`).
- Sizing the canvas replaces its buffer too. So once it has shown an image, the presenter sizes it,
  with the image drawn over it in the same task (`gpu/core/drawingSize.ts`): a resize keeps the last
  image on screen, stretched to the canvas's box, while the device grants the targets of the new
  size, and a held frame never presents targets granted meanwhile, which hold no image yet
  (`gpu.composedDisplay`, read by `freshDisplay`, `frame/io/displayRead.ts`).
