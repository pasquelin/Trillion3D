//! The surface of a collision tile as the page reads it: the very triangles the tile's collider is
//! cooked from (a mesh tile's collision cut, a height field's grid as drawn), each vertex once, in
//! object space, stored as a content-addressed object beside the cooked shape and named by the
//! tile's `surface` descriptor. The engine's shapes are the physics engine's binary state, readable
//! by its module alone; this is what a page reads synchronously — a brush's trace, an overlap, the
//! triangles a fill covers (`sdk-browser/src/foliage/surfaceFile.ts`, `modelSurface.ts`).
//!
//! Little-endian: a 16-byte head — magic `T3SF`, version (`SURFACE_VERSION`), vertex count,
//! triangle count (`u32` each) —, then three `f32` a vertex, then three `u32` a triangle, each a
//! rank among the vertices.
use crate::{Options, Result};
use serde_json::Value;

/// Magic of a tile's surface.
pub(crate) const SURFACE_MAGIC: &[u8; 4] = b"T3SF";
/// Version of a tile's surface: a reader refuses any other.
pub(crate) const SURFACE_VERSION: u32 = 1;

/// The bytes of the surface of `vertices` (three floats each) and `indices` (three ranks a triangle).
pub(crate) fn surface_bytes(vertices: &[f32], indices: &[u32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(16 + 4 * (vertices.len() + indices.len()));
    out.extend_from_slice(SURFACE_MAGIC);
    let counts = [vertices.len() / 3, indices.len() / 3].map(|n| n as u32);
    for word in [SURFACE_VERSION, counts[0], counts[1]] {
        out.extend_from_slice(&word.to_le_bytes());
    }
    for value in vertices {
        out.extend_from_slice(&value.to_le_bytes());
    }
    for rank in indices {
        out.extend_from_slice(&rank.to_le_bytes());
    }
    out
}

/// The surface of `vertices` and `indices` stored as a content-addressed object: its descriptor.
pub(crate) fn store_surface(o: &Options, vertices: &[f32], indices: &[u32]) -> Result<Value> {
    super::cut::store_shape(o, &surface_bytes(vertices, indices))
}
