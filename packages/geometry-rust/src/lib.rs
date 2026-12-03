//! A mesh's cluster hierarchy — its exact clusters and the coarser levels its groups reduce to —
//! and the simplifier the reductions run, over arrays alone: no file, no clock, no device. The
//! native compiler builds every primitive with it; the browser's kernels the meshes a page makes
//! at run time. One source, the same bytes on both sides.
pub mod abi_meshes;
pub mod dag;
pub mod error;
pub mod par;
pub mod runtime;
pub mod simplify;
pub mod support;
#[doc(hidden)]
pub mod testing;
#[cfg(all(target_arch = "wasm32", target_os = "unknown"))]
pub mod wasm;

pub use abi_meshes::*;
pub use error::{invalid, CompilerError, Result};

/// A column-major affine transform, as a node of the scene places what it holds.
pub type Mat4 = [f64; 16];

/// Cut vertices, transformed once by placing node.
pub fn place(cut: &[f32], matrix: &Mat4, out: &mut Vec<f32>) {
    out.reserve(cut.len());
    for vertex in cut.as_chunks::<3>().0 {
        let world = trillion3d_math::matrix::transform_point(matrix, vertex.map(f64::from));
        out.push(world[0] as f32);
        out.push(world[1] as f32);
        out.push(world[2] as f32);
    }
}
