//! THE QUICK CUT OF A LARGE MESH: what a page shows of it while its own cut, which simplifies it
//! group by group for seconds, is on its way. Level 0 is the source, every triangle of it; each
//! level above lays a grid over the mesh's box and makes one vertex of the vertices a cell holds
//! (`Coarse`), read from the source at once — a pass over its triangles, no solve.
//!
//! A level is one group: the whole mesh changes level at once, as no border between two cells is
//! held in place. Its error is measured (`strays`): the farthest a source vertex lies from the
//! level's triangles about its cell. So the cut picks, under the same pixel error, a level that
//! strays no farther than the mesh's own would: taken over by it, nothing moves on screen.
//!
//! The clusters are runs of the triangles along a space-filling curve (`along_curve`), not the
//! parts of their graph: the graph was four fifths of the cut's time, and its tighter clusters
//! serve a shape drawn for good.
//!
//! The source is read as the mesh's own cut reads it (`laid_source`): a value that is not finite is
//! replaced and a normal that is not whole rebuilt, so neither refuses a page nor changes shade as
//! the own cut lands.
//!
//! Cost: O(vertices + triangles log(triangles)) a level, `GRIDS` levels at most.
use super::{level_settings, paged, Cut, Drawn};
use crate::dag::{laid_source, none_left, DagAttributes, DagBuild, Grown};
use crate::Result;
use trillion3d_page_codec::balls::points_ball;
use trillion3d_page_codec::encode::Attribute;

mod coarse;
mod lay;
mod strays;
use coarse::Source;
use lay::lay;

/// Cells along the longest side of the mesh's box, a coarser level each.
const GRIDS: [u32; 4] = [96, 48, 24, 12];
/// A level is kept where it draws at most the triangles of the one below over this.
const FEWER: usize = 2;

/// The quick cut of a static surface drawn in no order of its own.
pub(super) fn cut_quick(drawn: &Drawn, carried: &[&Attribute]) -> Result<Cut> {
    let settings = level_settings();
    let laid = laid_source(
        drawn.positions,
        DagAttributes { carried },
        drawn.indices,
        (&settings.input, settings.drop_near_collapsed),
    );
    if laid.indices.is_empty() {
        return Err(none_left());
    }
    let carried: Vec<&Attribute> = laid.attributes.iter().collect();
    let source = Source::of(&laid.positions, &laid.indices, &carried);
    let mut made = DagBuild {
        clusters: Vec::new(),
        groups: Vec::new(),
        tallies: Vec::new(),
        stalls: Vec::new(),
        grown: None,
        indices: laid.indices.clone(),
        triangle_source: Vec::new(),
        thinned_from: None,
    };
    let mut grown = Grown {
        positions: laid.positions.clone(),
        carried: laid.attributes.clone(),
        origin: (0..(laid.positions.len() / 3) as u32).collect(),
    };
    lay(&mut made, &laid.positions, &laid.indices, None);
    let ball = points_ball(&laid.positions, &laid.indices);
    let (mut held, mut error) = (laid.indices.len(), 0.0f64);
    for cells in GRIDS {
        let Some(coarse) = source.coarse(cells) else {
            break;
        };
        if coarse.cells.is_empty() {
            break;
        }
        if coarse.cells.len() * FEWER > held {
            continue;
        }
        held = coarse.cells.len();
        // A level never strays less than the one below, or the two would draw at once.
        error = error.max(source.strays(&coarse)).max(f64::MIN_POSITIVE);
        let indices = coarse.join(&source, &mut grown);
        lay(&mut made, &grown.positions, &indices, Some((error, ball)));
    }
    if !made.groups.is_empty() {
        made.grown = Some(grown);
    }
    let attributes = DagAttributes { carried: &carried };
    paged(made, (&laid.positions, attributes), drawn.deformation, true)
}
