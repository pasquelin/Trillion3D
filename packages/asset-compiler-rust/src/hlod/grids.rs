//! The partition's grids: the main ones the job sets (`partitionGrid`, or `partitionGrids`: one
//! per entry, `PartitionGrid::grids`), then the grids the HLOD layers' actors stream on, each of
//! the partition's scheme (`PartitionScheme`, `../compiler/tables/partition/grid.rs`):
//!
//! - `hashSet`, the reference's default: loose grids of each main grid that owns an object, its own
//!   chain, one per HLOD level, grid of layers' own and cell side and loading range, on the main
//!   grid's origin, flat as it is, each finest cell streaming by its content clipped to its cell;
//!   its cells loaded at priority 0. The chain has grids for the layers the main grid lists
//!   (`hlodLayers`, every layer of the job's HLOD by default) and for those alone: an actor of
//!   another is always loaded, as one of a layer not spatially loaded. A layer a grid of layers'
//!   own names (`hlodLayerGrids`, the reference's HLOD setups) streams on that grid's grid at its
//!   level; any other on its level's. Each size of a layer's grid is that entry's, else the one the
//!   job names its level (`hlodGrids` of the main grid), else the layer's own where the job's
//!   layers name it (`cellSize`, `loadingRange`, as the reference's HLOD layer gives its grid; the
//!   simple form's levels name none, `Hlod::layer_sizes`), else the main grid's doubled `i + 1`
//!   times at level `i` (`loose_sizes`): layers of one level, entry and sizes share a grid. An
//!   actor lies in the cell its loose grid gives it (`LooseGrid::place`): no actor of a layer with
//!   grids is always loaded.
//! - `spatialHash`: the grid the layer names (`HlodLayer::cell_size`, `loading_range`, each else
//!   `DEFAULT_HLOD_CELL_SIZE` and `DEFAULT_HLOD_LOADING_RANGE`), the layers
//!   of one level, cell side and loading range sharing one whichever main grid their objects
//!   stream on, each a square grid over the world centred on the world's origin, its cells loaded
//!   by priority `HLOD_GRID_PRIORITY` plus its level, after the main grids'. Every square grid
//!   takes the first grid's square settings, which are the whole partition's. An actor lies in the
//!   cell of its grid its bounds give it (`SquareGrid::place`); one no cell below its grid's top
//!   holds is always loaded.
//!
//! An actor built by a layer not spatially loaded is always loaded, on no grid.
//!
//! Each grid has a name a streaming source targets it by (`Grids::names`), as the reference's
//! runtime grids have: a main grid the job's (`partitionGrids`) — the first, unnamed, the default
//! grid's of its scheme, `MainPartition` or `MainGrid` (`PartitionScheme::main_grid_name`) —, an
//! HLOD grid of `hashSet` its main grid's and its first layer's, `main:layer`, as the reference's
//! hash set names the grid of an HLOD setup (`ResolveRuntimeGridNameForHLODLayer`, a setup named
//! after its layer), and one of `spatialHash` `HLOD<level>_<cell side>m_<loading range>m`, as the
//! reference's spatial hash names its HLOD grids (`GetHLODGridName`). The reference prints whole
//! metres, the centimetres it holds truncated; here a side or a range of a fraction of a metre
//! prints that fraction (`25.6m`), so that two grids a truncation would merge keep two names. No
//! main grid's name holds a `:` (`PARTITION_GRID_NAME_FORBIDDEN`): no `hashSet` HLOD grid is named
//! as one.
use crate::compiler::args::{GridSettings, PartitionScheme, StreamBounds};
use crate::compiler::tables::partition::grid::{CellGrid, Coord};
use crate::compiler::tables::partition::loose::LooseGrid;
use crate::compiler::tables::partition::square::SquareGrid;
use crate::compiler::tables::partition::Box6;
use crate::*;

/// The priority a square HLOD grid's cells load by, plus its level: after the main grid's by
/// default.
const HLOD_GRID_PRIORITY: u32 = 100;
/// The priority a loose HLOD grid's cells load by: the reference's HLOD partitions', which no
/// setting changes.
const LOOSE_HLOD_PRIORITY: u32 = 0;

/// One grid of the partition: the rank of the main grid it belongs to — its own for a main grid,
/// none for a square HLOD grid, which every main grid shares —, its level — the HLOD level of the
/// actors it streams, 0 for a main grid —, its loading range, metres, the priority its cells load
/// by, the lower the sooner, whether a load blocks on its slow streaming — a main grid's as the
/// job names it, an HLOD grid's never —, and its grid, of the scheme's kind.
pub(crate) struct GridSpec {
    pub main: Option<usize>,
    pub level: usize,
    pub range: f64,
    pub priority: u32,
    pub blocks: bool,
    pub grid: CellGrid,
}

impl GridSpec {
    /// The cell of this grid `bounds` goes to, `None` when always loaded (`CellGrid::place`).
    pub(crate) fn place(&self, bounds: &Box6) -> Option<Coord> {
        self.grid.place(bounds)
    }
}

/// The partition's grids — the main ones first, then one per key a spatially loaded layer names,
/// in their order —, their names, and, for each main grid, the grid each layer's actors lie on.
pub(crate) struct Grids {
    pub list: Vec<GridSpec>,
    /// Each grid's name, in `list`'s order (the module's).
    pub names: Vec<String>,
    /// How many of the first grids are main ones.
    pub mains: usize,
    of_layer: Vec<Vec<Option<usize>>>,
}

/// The cell side and loading range, metres, of the loose grid a layer's actors stream on at HLOD
/// level `level` in the chain of main grid `g`, `own` the rank of the grid of layers' own that
/// names it, if any, `named` the sizes the layer names (`Hlod::layer_sizes`): each size as that
/// grid names it (`hlodLayerGrids`), else as `g` names its level's (`hlodGrids`), else as the
/// layer names it, else `g`'s own doubled `level + 1` times. The main grid's settings come first,
/// as the reference reads them from the partition; the layer's own stand in for the doubling.
fn loose_sizes(
    g: &GridSettings,
    (named, own): ([Option<f64>; 2], Option<usize>),
    level: usize,
) -> [f64; 2] {
    let scale = 2f64.powi(level as i32 + 1);
    let [own_cell, own_range] = own.map_or([None, None], |own| g.loose.hlod_layer_grids[own].sizes);
    let [cell, range] = (g.loose.hlod_grids.get(level).copied()).unwrap_or_default();
    [
        (own_cell.or(cell).or(named[0])).unwrap_or(g.cell_size * scale),
        (own_range.or(range).or(named[1])).unwrap_or(g.loading_range * scale),
    ]
}

/// The main grid `g` at rank `at`, of kind `kind`.
fn main_spec(g: &GridSettings, at: usize, kind: CellGrid) -> GridSpec {
    GridSpec {
        main: Some(at),
        level: 0,
        range: g.loading_range,
        priority: g.priority,
        blocks: g.block_on_slow_streaming,
        grid: kind,
    }
}

impl Grids {
    /// The job's main grids and the grids of `hlod`'s layers at their `levels` (`Hlod::levels`),
    /// of the job's scheme, an HLOD chain for each main grid `owning` names, those that own an
    /// object; a square grid spans `world`, the box around every node that may stream.
    pub(crate) fn of(
        (hlod, levels, grid): (&Hlod, &[Option<usize>], &PartitionGrid),
        world: &Box6,
        owning: impl Iterator<Item = usize>,
    ) -> Self {
        let mut owners = vec![false; grid.grids.len()];
        owning.for_each(|main| owners[main] = true);
        match grid.scheme {
            PartitionScheme::HashSet => Self::loose((hlod, levels), &grid.grids, &owners),
            PartitionScheme::SpatialHash => Self::square((hlod, levels), &grid.grids, world),
        }
    }

    /// The loose grids of `hashSet`: each of the main grids `all`, then its own HLOD level grids,
    /// for the layers it lists (`LooseSettings::lists`) when it owns an object (`owners`): one per
    /// level, grid of layers' own (`LooseSettings::own_grid`), cell side and loading range
    /// (`loose_sizes`).
    fn loose(
        (hlod, levels): (&Hlod, &[Option<usize>]),
        all: &[GridSettings],
        owners: &[bool],
    ) -> Self {
        let loose = |g: &GridSettings, cell: f64, bounds: StreamBounds| {
            CellGrid::Loose(LooseGrid {
                cell,
                origin: g.origin,
                flat: g.loose.flat,
                bounds,
            })
        };
        let mains = (all.iter().enumerate())
            .map(|(at, g)| main_spec(g, at, loose(g, g.cell_size, g.loose.stream_bounds)))
            .collect();
        // Positive `f64`s order as their bits do: a job whose layers name no size keeps one key
        // per level and grid of layers' own, in the order it had.
        let key = |main: usize, l: &HlodLayer, level: usize| {
            let own = all[main].loose.own_grid(&l.name);
            let [cell, range] = loose_sizes(&all[main], (hlod.layer_sizes(l), own), level);
            (main, level, own, cell.to_bits(), range.to_bits())
        };
        Self::keyed(
            (hlod, levels),
            (mains, all),
            |main, l| owners[main] && all[main].loose.lists(&l.name),
            (key, |main: usize, l: &HlodLayer, _| {
                format!("{}:{}", all[main].name, l.name)
            }),
            |(main, level, _, cell, range)| GridSpec {
                main: Some(main),
                level,
                range: f64::from_bits(range),
                priority: LOOSE_HLOD_PRIORITY,
                blocks: false,
                grid: loose(&all[main], f64::from_bits(cell), StreamBounds::Clipped),
            },
        )
    }

    /// The square grids of `spatialHash` over `world`: each of the main grids `all`, then the HLOD
    /// grids the layers name, shared by every main grid, all under the first grid's settings.
    fn square(
        (hlod, levels): (&Hlod, &[Option<usize>]),
        all: &[GridSettings],
        world: &Box6,
    ) -> Self {
        let square = |cell: f64, origin: [f64; 2]| {
            CellGrid::Square(SquareGrid::over(world, cell, origin, all[0].square))
        };
        let mains = (all.iter().enumerate())
            .map(|(at, g)| {
                let origin = [g.origin[0], g.origin[2]];
                main_spec(g, at, square(g.cell_size, origin))
            })
            .collect();
        // Positive `f64`s order as their bits do: by level, then cell side, then range.
        let key = |_: usize, l: &HlodLayer, level: usize| {
            let cell = l.cell_size.unwrap_or(DEFAULT_HLOD_CELL_SIZE);
            let range = l.loading_range.unwrap_or(DEFAULT_HLOD_LOADING_RANGE);
            (level, cell.to_bits(), range.to_bits())
        };
        // Its HLOD grids are the layers', whichever main grid owns an object: every chain
        // reaches them.
        let name = |_: usize, _: &HlodLayer, (level, cell, range): (usize, u64, u64)| {
            let [cell, range] = [cell, range].map(f64::from_bits);
            format!("HLOD{level}_{cell}m_{range}m")
        };
        Self::keyed(
            (hlod, levels),
            (mains, all),
            |_, _| true,
            (key, name),
            |(level, cell, range)| GridSpec {
                main: None,
                level,
                range: f64::from_bits(range),
                priority: HLOD_GRID_PRIORITY + level as u32,
                blocks: false,
                grid: square(f64::from_bits(cell), [0.0, 0.0]),
            },
        )
    }

    /// `mains`, the main grids `all` set, then one grid per key `key` gives a spatially loaded
    /// layer of `hlod` at its level (`levels`) in the chain of a main grid, where `has` says the
    /// chain has grids for the layer, in the keys' order, each as `spec` makes it, named as `name`
    /// names it for the first layer, in the job's order, of the first main grid whose chain keys a
    /// layer so; each main grid's layers' actors on the grid of their key, none for a layer not
    /// spatially loaded, without grids on that main grid, or no object's chain reaches.
    fn keyed<K: Ord + Copy>(
        (hlod, levels): (&Hlod, &[Option<usize>]),
        (mains, all): (Vec<GridSpec>, &[GridSettings]),
        has: impl Fn(usize, &HlodLayer) -> bool,
        (key, name): (
            impl Fn(usize, &HlodLayer, usize) -> K,
            impl Fn(usize, &HlodLayer, K) -> String,
        ),
        spec: impl Fn(K) -> GridSpec,
    ) -> Self {
        let count = mains.len();
        let rows: Vec<Vec<Option<K>>> = (0..count)
            .map(|main| {
                (hlod.layers.iter().zip(levels))
                    .map(|(l, level)| {
                        let level = (*level)?;
                        (l.spatially_loaded && has(main, l)).then(|| key(main, l, level))
                    })
                    .collect()
            })
            .collect();
        let keys: BTreeSet<K> = rows.iter().flatten().flatten().copied().collect();
        let at: BTreeMap<K, usize> = (keys.iter().enumerate())
            .map(|(rank, &k)| (k, count + rank))
            .collect();
        let mut list = mains;
        list.extend(keys.iter().map(|&k| spec(k)));
        let mut names: Vec<String> = all.iter().map(|g| g.name.clone()).collect();
        names.resize(list.len(), String::new());
        for (main, row) in rows.iter().enumerate() {
            for (l, k) in hlod.layers.iter().zip(row) {
                if let Some(k) = k {
                    let named = &mut names[at[k]];
                    if named.is_empty() {
                        *named = name(main, l, *k);
                    }
                }
            }
        }
        let of_layer: Vec<Vec<Option<usize>>> = (rows.iter())
            .map(|row| row.iter().map(|k| k.map(|k| at[&k])).collect())
            .collect();
        Self {
            list,
            names,
            mains: count,
            of_layer,
        }
    }

    /// Main grid `at`.
    pub(crate) fn main(&self, at: usize) -> &GridSpec {
        &self.list[at]
    }

    /// Where an actor of layer `layer`, in the chain of main grid `main`, bounded by `bounds` lies:
    /// its grid and its cell there; `None` when it is always loaded — its layer not spatially
    /// loaded, or no cell below its grid's top holding it whole.
    pub(crate) fn place(&self, main: usize, layer: usize, bounds: &Box6) -> Option<(usize, Coord)> {
        let grid = self.of_layer[main][layer]?;
        Some((grid, self.list[grid].place(bounds)?))
    }
}

#[cfg(test)]
mod tests;
