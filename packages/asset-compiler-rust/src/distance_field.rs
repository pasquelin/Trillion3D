//! A mesh's signed distance field: the distance from a point near it to its surface, negative
//! inside, sampled in bricks of 8³ voxels and stored in three mips, for the field-sky
//! occlusion of the sky light and the software ray tracing.
//!
//! The field is built from the mesh's level-0 triangles, in centimetres
//! (`DISTANCE_FIELD_UNITS_PER_METRE`), exactly as its mesh build does:
//! - the box of the mesh, at least one unit of half-extent, is the field's `bounds`; a mesh mostly
//!   two-sided — a quarter of its triangles or more, or built as if (`distanceFieldTwoSided`) — has
//!   it grown by a texel (`grid.rs`);
//! - its mip 0 holds `size × density × scale / 7` bricks along an axis, rounded and held between 1
//!   and the most the resolution allows (`grid.rs`); each mip halves them, rounding up;
//! - a brick holds 8 voxels an axis, 7 of them its own and the eighth shared with the next brick
//!   for the trilinear filter; the field keeps a voxel's border around the mesh for the gradient;
//! - a voxel holds its distance, in the band of four voxels either side of the surface, in one
//!   byte (`brick.rs`): the unsigned distance is the nearest triangle's; it is negative when more
//!   than a quarter of 98 rays across the sphere hit a back face (`samples.rs`, `scene.rs`); the
//!   voxels are measured on the GPU, the same walks in single precision (`gpu.rs`), or on the CPU
//!   where there is none;
//! - a brick holding only the far side of the band, all 0 or all 255, is not stored; its cell of
//!   the indirection table holds `0xffffffff` (`build.rs`).
//!
//! An HLOD cell's actors have a field too, where their layer allows one (`allowDistanceField`): built
//! from the actors' own level-0 triangles in the world's space, at the settings of the scene's
//! meshes (`actors.rs`).
//!
//! `distanceFields.bin` (`encode.rs`) holds every field: its box and its mips' placement in the
//! volume; each mip's data is a cache object of its own. The manifest's `distanceFields` section
//! names the file and those objects.
pub(crate) mod abi;
mod actors;
mod brick;
mod build;
mod encode;
mod gpu;
mod grid;
mod ray_tree;
mod samples;
mod scene;
mod settings;
mod stage;
mod stored;

/// A box's six faces, four corners each wound outward, corner bit `k` set at its high end on axis
/// `k`: the closed boxes the tests measure.
#[cfg(test)]
const BOX_FACES: [[usize; 4]; 6] = [
    [0, 4, 6, 2],
    [1, 3, 7, 5],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 2, 3, 1],
    [4, 5, 7, 6],
];

/// The twelve triangles of a closed box wound outward, as corners of `BOX_FACES` (each face's fan
/// `a b c`, `a c d`).
#[cfg(test)]
pub(crate) fn box_triangle_corners() -> impl Iterator<Item = [usize; 3]> {
    (BOX_FACES.iter()).flat_map(|&[a, b, c, d]| [[a, b, c], [a, c, d]])
}

/// The corner `c` of the box `low, high`: bit `k` of `c` set takes `high` on axis `k`.
#[cfg(test)]
pub(crate) fn box_corner(low: [f32; 3], high: [f32; 3], c: usize) -> [f32; 3] {
    [0, 1, 2].map(|k| if (c >> k) & 1 == 1 { high[k] } else { low[k] })
}

/// The box `low, high` closed, its twelve triangles wound outward.
#[cfg(test)]
pub(crate) fn box_triangles(low: [f32; 3], high: [f32; 3]) -> impl Iterator<Item = [[f32; 3]; 3]> {
    box_triangle_corners().map(move |t| t.map(|c| box_corner(low, high, c)))
}

pub(crate) use actors::{actors_field, actors_scene, field_bytes, scene_bytes, ActorTriangles};
pub(crate) use encode::{Owner, Placed};
pub(crate) use samples::hemisphere;
pub(crate) use scene::Scene;
pub(crate) use settings::DistanceFieldSettings;
pub(crate) use stage::{
    build_mesh_fields, plan_mesh_fields, source_meshes, write_distance_fields, DistanceFieldInputs,
};
