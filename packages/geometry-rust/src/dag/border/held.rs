//! The positions of the border a cut made of a mesh (`cut_border`) that a region of it uses, and
//! whether a solve of that region holds them (`HeldCut::holds`), as a group of every level of its
//! DAG keeps them (`solved::attempt`), and a source's fallback, which the merged layers take; its
//! solves hold them drawn where they can (`Region::hold`).
use crate::simplify::region::{Region, SolvedRegion};
use trillion3d_page_codec::edges::position_key;
use trillion3d_page_codec::hash::{word_map, WordMap, WordSet};

/// In `HeldCut::at`, a vertex off the border a cut made.
const OFF: u32 = u32::MAX;

/// The positions of the border a cut made that a region uses: per vertex of the region, the rank
/// of its position among them (`OFF` for none), and per such position, by its bits, its rank.
pub struct HeldCut {
    at: Vec<u32>,
    ranks: WordMap<[u32; 3], u32>,
}

impl HeldCut {
    /// The positions of `cut` that the vertices of `region` lie at, as it was given, each held
    /// drawn by the region's solves (`Region::hold`): the simplifier keeps what this judges.
    pub fn of(cut: &WordSet<[u32; 3]>, region: &mut Region) -> Self {
        let mut ranks: WordMap<[u32; 3], u32> = word_map(0);
        if cut.is_empty() {
            return Self {
                at: Vec::new(),
                ranks,
            };
        }
        let at: Vec<u32> = (0..region.remap.len() as u32)
            .map(|v| {
                let key = position_key(&region.source, v);
                match cut.contains(&key) {
                    true => {
                        let next = ranks.len() as u32;
                        *ranks.entry(key).or_insert(next)
                    }
                    false => OFF,
                }
            })
            .collect();
        if !ranks.is_empty() {
            region.hold(at.iter().map(|&rank| rank != OFF).collect());
        }
        Self { at, ranks }
    }

    /// How many positions the region holds of the border a cut made.
    pub fn positions(&self) -> usize {
        self.ranks.len()
    }

    /// The fewest triangles a solve keeping every one of these positions leaves: a triangulation of
    /// a border's `b` positions alone holds `b - 2`.
    pub fn triangles(&self) -> usize {
        self.positions().saturating_sub(2)
    }

    /// Whether the solve `solved` of the region leaves every one of these positions where it was
    /// and drawn, or takes it away with the surface around it: no vertex lying at one moved off
    /// it, and each one drawn by one of the solve's triangles — by a vertex left there or one
    /// moved onto it — unless the solve drew nothing its triangles joined it to (`taken_whole`). A
    /// hold keeps a position only while the solve's target leaves it room: the simplifier merges
    /// two locked positions where nothing else reaches it, at a third point (that vertex moved) or
    /// at one of the two, the vertices at the other made one with those kept and the position
    /// drawn no more, nothing moved (`simplify::region::collapse`), the surface around it kept; so
    /// too it takes away the last triangles at a held position, a free neighbour collapsed onto
    /// the next one along the row (`collapse/held.rs`); and the triangles it takes away in order
    /// once the collapses run out take their positions with them, the triangles beside kept. An
    /// imprint the solve takes whole leaves nothing to meet a neighbour, as a bush's on the face of
    /// its mesh's box: its positions go free.
    pub fn holds(&self, solved: &SolvedRegion) -> bool {
        if self.ranks.is_empty() {
            return true;
        }
        let (mut visited, mut drawn) = (vec![false; self.at.len()], vec![false; self.positions()]);
        let mut left = self.positions();
        for &v in &solved.indices {
            if std::mem::replace(&mut visited[v as usize], true) {
                continue;
            }
            let mut rank = self.at[v as usize];
            // A vertex left as it was draws its own position: only a moved one is read again.
            if solved.moved(v as usize) {
                let to = position_key(&solved.positions, v);
                if rank == OFF {
                    rank = self.ranks.get(&to).copied().unwrap_or(OFF);
                } else if to != position_key(&solved.region.source, v) {
                    return false;
                }
            }
            if rank != OFF && !std::mem::replace(&mut drawn[rank as usize], true) {
                left -= 1;
            }
        }
        left == 0 || self.taken_whole(solved, (&visited, &drawn))
    }

    /// Whether the solve `solved` drew nothing the region's triangles joined to the positions it
    /// left drawn by none of its triangles (`drawn`, per rank): none of the vertices of a triangle
    /// at one is still drawn (`visited`, per vertex), wherever the solve moved it, nor its
    /// position by another vertex. A position merged into its neighbour along the row, or whose
    /// triangles alone went, leaves its neighbours drawn.
    fn taken_whole(&self, solved: &SolvedRegion, (visited, drawn): (&[bool], &[bool])) -> bool {
        let region = solved.region;
        let kept: WordSet<[u32; 3]> = (0..visited.len() as u32)
            .filter(|&v| visited[v as usize])
            .map(|v| position_key(&solved.positions, v))
            .collect();
        let left_out = |v: u32| {
            let rank = self.at[v as usize];
            rank != OFF && !drawn[rank as usize]
        };
        let gone =
            |v: u32| !visited[v as usize] && !kept.contains(&position_key(&region.source, v));
        let triangles = region.compact.as_chunks::<3>().0.iter();
        triangles
            .filter(|t| t.iter().any(|&v| left_out(v)))
            .all(|t| t.iter().all(|&v| gone(v)))
    }
}
