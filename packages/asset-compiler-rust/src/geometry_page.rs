//! What the compiler adds to a geometry page beyond the codec: the deformation it learns of a primitive. The grid its clusters are quantized on is the geometry crate's (`dag::bounds::page_grid`).
pub(crate) mod deform;
