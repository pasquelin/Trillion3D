//! A held position (`Input::held`): a locked one the solve keeps drawn — the border a cut made of a
//! mesh, which its neighbour meets (`dag::border::HeldCut`). A lock keeps a position where it is,
//! but a free position collapsed onto a locked one takes away the triangles that run both, and with
//! them a third position whose last triangles they were: a sheet's rim ending beside a hole, its
//! last position drawn by one triangle alone. Such a collapse costs as merging two locked positions
//! does (`merge.rs`), so the queue takes it only where nothing else reaches the target — unless it
//! takes away whole the piece around it, none of the positions of the triangles it takes left
//! drawn: a card standing on the cut goes whole, as the hold lets it (`HeldCut::holds`). That cost
//! reads the triangles at a third position, so a collapse that takes one from a held position
//! sends back to be weighed again the pair that would now take the rest (`across_held`).
use super::{Simplifier, ADJ_TRI, HELD, MERGE_MASK, P};
use trillion3d_math::geometry::triangle::{next_corner, prev_corner};

impl Simplifier {
    /// Whether the collapse whose triangles are gathered (`adj_tris`, the corners at its two ends
    /// flagged, `MERGE_MASK`), its merged position keeping `lock` (its ends' `LOCKED` and `HELD`),
    /// leaves a held position drawn by none of its triangles — the merged one where every gathered
    /// triangle goes, or the third corner of one that goes, every triangle there going — while it
    /// leaves drawn a position of the triangles it takes away. None where nothing is held: a
    /// collapse no held corner of its triangles reaches — the common one — reads their flags alone,
    /// the merged position's hold among them (`lock` is its ends' corners'); any other reads once
    /// whether each triangle goes, and whether a held third corner is left drawn.
    pub(super) fn strands_held(&self, adj_tris: &[usize], lock: u8) -> bool {
        let held = |corner: usize| self.corner_flags[corner] & HELD != 0;
        if !self.holding || !adj_tris.iter().any(|&tri| (tri * 3..tri * 3 + 3).any(held)) {
            return false;
        }
        let (mut every_goes, mut stranded) = (true, false);
        for &tri in adj_tris {
            if !self.goes(tri) {
                every_goes = false;
            } else if !stranded {
                // The corner off the collapse's ends of a triangle that goes.
                let third = self.third(tri);
                stranded = third.is_some_and(|corner| held(corner) && self.undrawn(corner));
            }
        }
        stranded |= lock & HELD != 0 && every_goes;
        // Taken whole: every gathered triangle goes, and none of their third corners stays drawn.
        let thirds = || adj_tris.iter().filter_map(|&tri| self.third(tri));
        stranded && !(every_goes && thirds().all(|corner| self.undrawn(corner)))
    }

    /// Whether the gathered triangle `tri` goes with the collapse: a corner at each of its ends.
    fn goes(&self, tri: usize) -> bool {
        let at_end = |&corner: &usize| self.corner_flags[corner] & MERGE_MASK != 0;
        (tri * 3..tri * 3 + 3).filter(at_end).count() > 1
    }

    /// The corner of the triangle `tri` at neither end of the collapse, if any.
    fn third(&self, tri: usize) -> Option<usize> {
        (tri * 3..tri * 3 + 3).find(|&corner| self.corner_flags[corner] & MERGE_MASK == 0)
    }

    /// Whether the triangle `tri` goes with the collapse: gathered (`ADJ_TRI`, on its first
    /// corner) and going.
    fn taken(&self, tri: usize) -> bool {
        self.corner_flags[tri * 3] & ADJ_TRI != 0 && self.goes(tri)
    }

    /// Whether every live triangle at the position of `corner` goes with the collapse.
    fn undrawn(&self, corner: usize) -> bool {
        let p = self.position(self.indexes[corner]);
        (self.corner_hash.at(p).iter()).all(|&at| self.taken(at as usize / 3))
    }

    /// Hands `found` the pair across each held position the collapse being made — its corners
    /// moved, still flagged — takes a triangle from, the third corner of one that goes: the pair
    /// whose collapse would then take every triangle left there (`across`), whose cost
    /// (`strands_held`) was weighed while that triangle drew it too. The pairs at the vertices of
    /// the gathered triangles are weighed again anyway; this one has no end among them where two
    /// fans meet at that position, a sheet's rim pinched where a hole reaches it.
    pub(super) fn across_held(&self, adj_tris: &[usize], found: &mut Vec<u32>) {
        if !self.holding {
            return;
        }
        let held = |corner: &usize| self.corner_flags[*corner] & HELD != 0;
        for &tri in adj_tris.iter().filter(|&&tri| self.goes(tri)) {
            let Some([x, y]) = self.third(tri).filter(held).and_then(|c| self.across(c)) else {
                continue;
            };
            self.for_pairs_at(x, |pair| {
                if self.pairs[pair as usize].contains(&y) {
                    found.push(pair);
                }
            });
        }
    }

    /// The two positions besides its own every triangle the collapse leaves at the position of
    /// `corner` runs, if they are the same two: a pair of them would take every one.
    fn across(&self, corner: usize) -> Option<[P; 2]> {
        let p = self.position(self.indexes[corner]);
        let mut left = (self.corner_hash.at(p).iter())
            .map(|&at| at as usize)
            .filter(|&at| !self.taken(at / 3));
        let first = left.next()?;
        let ends = [next_corner(first), prev_corner(first)].map(|c| self.position(self.indexes[c]));
        let runs = |at: usize| {
            let tri = at / 3 * 3;
            (ends.iter()).all(|&end| (tri..tri + 3).any(|c| self.position(self.indexes[c]) == end))
        };
        left.all(runs).then_some(ends)
    }
}
