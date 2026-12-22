//! A mesh's field built: the bricks of each mip measured on the GPU (`gpu.rs`) or, where it cannot,
//! in parallel on the CPU, the ones holding a surface's band kept in the order of their cells, and
//! each mip's indirection table naming where they are.
use super::abi::DISTANCE_FIELD_MIPS;
use super::brick::{brick, Brick, BRICK_VOXELS};
use super::gpu;
use super::grid::{Grid, MipGrid};
use super::samples::directions;
use super::scene::Scene;
use super::DistanceFieldSettings;
use crate::hlod::flatten::gpu::{device, failed};
use crate::plugins::scene::cancel;
use rayon::prelude::*;
use std::sync::atomic::AtomicBool;

/// What a cell of the indirection table holds when its brick is not stored.
pub(super) const NO_BRICK: u32 = u32::MAX;

/// What a voxel of a built field keeps at most: its byte, as much again of the growth of the list it
/// is stored in (`Mip::voxels`), and its cell's word of the indirection table, a share of a byte.
pub(super) const KEPT_VOXEL_BYTES: usize = 3;

/// One mip of a field.
#[derive(Default)]
pub(super) struct Mip {
    /// The bricks along each axis.
    pub bricks: [usize; 3],
    /// The distance scale and bias, the volume-to-virtual-UV scale and add (`MipGrid`).
    pub scale_bias: [f64; 2],
    pub uv_scale: [f64; 3],
    pub uv_add: [f64; 3],
    /// Per cell, `z` then `y` then `x`, the rank of its brick among those stored, or `NO_BRICK`.
    pub indirection: Vec<u32>,
    /// The stored bricks' voxels, one after the other.
    pub voxels: Vec<u8>,
}

impl Mip {
    /// The bricks stored.
    pub(super) fn stored(&self) -> usize {
        self.voxels.len() / BRICK_VOXELS
    }
}

/// A mesh's field: its box and its mips, finest first.
pub(super) struct Field {
    pub low: [f64; 3],
    pub high: [f64; 3],
    pub two_sided: bool,
    pub mips: [Mip; DISTANCE_FIELD_MIPS],
    /// Why its voxels were measured on the CPU rather than the GPU, none when on the GPU: told in
    /// the stage's report, so a slower build is never silent.
    pub on_cpu: Option<String>,
    /// The voxels the GPU measured in doubt and the CPU measured again in double precision.
    pub remeasured: usize,
}

/// The cell, `x` fastest, of rank `rank` in a grid of `bricks`.
pub(super) fn cell(rank: usize, bricks: [usize; 3]) -> [usize; 3] {
    [
        rank % bricks[0],
        (rank / bricks[0]) % bricks[1],
        rank / (bricks[0] * bricks[1]),
    ]
}

/// The grid of `scene`'s box at `settings` and its mips' placements.
#[cfg(test)]
pub(super) fn grids(scene: &Scene, settings: &DistanceFieldSettings) -> (Grid, MipGrids) {
    grids_over(scene, (scene.low, scene.high), settings)
}

/// The placements of a field's mips, finest first.
pub(super) type MipGrids = [MipGrid; DISTANCE_FIELD_MIPS];

/// Every brick of every mip of a field, finest first, cell after cell.
pub(super) type MipBricks = [Vec<Brick>; DISTANCE_FIELD_MIPS];

/// The grid of the box `low, high` of `scene` at `settings` and its mips' placements.
fn grids_over(
    scene: &Scene,
    (low, high): ([f64; 3], [f64; 3]),
    settings: &DistanceFieldSettings,
) -> (Grid, MipGrids) {
    let grid = Grid::of(low, high, settings, scene.mostly_two_sided);
    let mips = std::array::from_fn(|index| grid.mip(index));
    (grid, mips)
}

/// Every brick of every mip of `scene`, cell after cell, measured along `rays` on the CPU, in
/// parallel; the compilation's refusal once `cancelled` is raised.
pub(super) fn on_cpu(
    scene: &Scene,
    mips: &MipGrids,
    rays: &[[f64; 3]],
    cancelled: &AtomicBool,
) -> crate::Result<MipBricks> {
    let mut bricks: MipBricks = Default::default();
    for (out, mip) in bricks.iter_mut().zip(mips) {
        *out = (0..mip.cells())
            .into_par_iter()
            .map(|rank| {
                cancel::check(cancelled)?;
                Ok(brick(scene, mip, rays, cell(rank, mip.bricks)))
            })
            .collect::<crate::Result<_>>()?;
    }
    Ok(bricks)
}

/// The field of the mips `mips` of `grid`, their bricks `measured` (`on_cpu`, `gpu::measure`):
/// those holding a surface's band stored in the order of their cells.
pub(super) fn assemble(
    (grid, mips): (&Grid, &MipGrids),
    mut measured: MipBricks,
    two_sided: bool,
) -> Field {
    let mips = std::array::from_fn(|index| {
        let (mip, measured) = (&mips[index], std::mem::take(&mut measured[index]));
        let (mut indirection, mut voxels) = (vec![NO_BRICK; measured.len()], Vec::new());
        let mut stored = 0u32;
        for (slot, measured) in indirection.iter_mut().zip(measured) {
            if measured.stored() {
                *slot = stored;
                stored += 1;
                voxels.extend(measured.voxels);
            }
        }
        Mip {
            bricks: mip.bricks,
            scale_bias: mip.scale_bias(),
            uv_scale: mip.uv_scale,
            uv_add: mip.uv_add,
            indirection,
            voxels,
        }
    });
    Field {
        low: grid.low,
        high: grid.high,
        two_sided,
        mips,
        on_cpu: None,
        remeasured: 0,
    }
}

/// Whether the machine's device measures a field faster than the CPU: refused when none opens, or
/// when the processor emulates the one that does (`emulated`).
fn worthwhile() -> crate::Result<()> {
    emulated(device()?.software())
}

/// The refusal of a device the processor emulates, named `software`: it shares the cores of the
/// CPU's walk and runs every voxel the slower way, to the same bytes.
pub(super) fn emulated(software: Option<&str>) -> crate::Result<()> {
    software.map_or(Ok(()), |name| {
        Err(failed(format!("the processor emulates the adapter {name}")))
    })
}

/// The field of `scene` at the grid its box and `settings` give: its voxels measured on the GPU,
/// or on the CPU when the GPU cannot (no adapter, one the processor emulates, a scene past one
/// binding, a failed batch) — the same field, byte for byte (`gpu.rs`), the reason told when it is
/// the CPU's. Raising `cancelled` stops either and refuses the field as the compilation's cancel.
pub(super) fn build(
    scene: &Scene,
    settings: &DistanceFieldSettings,
    cancelled: &AtomicBool,
) -> crate::Result<Field> {
    build_box(scene, scene.low, scene.high, settings, cancelled)
}

/// The field of the box `low, high` of `scene` — a tile of a long mesh (`grid::tiles`) —, built as
/// `build` does: the grid covers the box, but the distances see all of `scene`'s triangles, so a
/// voxel near the box's border is measured against the surface just outside it.
pub(super) fn build_box(
    scene: &Scene,
    low: [f64; 3],
    high: [f64; 3],
    settings: &DistanceFieldSettings,
    cancelled: &AtomicBool,
) -> crate::Result<Field> {
    let (grid, mips) = grids_over(scene, (low, high), settings);
    let rays = directions();
    let (measured, reason, remeasured) =
        match worthwhile().and_then(|()| gpu::measure(scene, &mips, &rays, cancelled)) {
            Ok((measured, remeasured)) => (measured, None, remeasured),
            Err(refused) if refused.stops_job() => return Err(refused),
            Err(refused) => (
                on_cpu(scene, &mips, &rays, cancelled)?,
                Some(refused.to_string()),
                0,
            ),
        };
    Ok(Field {
        on_cpu: reason,
        remeasured,
        ..assemble((&grid, &mips), measured, scene.mostly_two_sided)
    })
}
