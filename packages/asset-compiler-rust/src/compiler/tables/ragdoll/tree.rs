//! The tree the parts make, parents first, and where each part's bone stands: read by the roles
//! (`roles/topology.rs`, `animal.rs`) and by a creature's limbs' hinges (`hinges.rs`).
use super::names::Role;
use super::roles::flat;
use super::select::Part;
use super::skinned::Bone;
use trillion3d_math::vector::vecn::{dot, sub};

/// The tree of parts, and where each part's bone stands.
pub(super) struct Tree<'a> {
    bones: &'a [Bone],
    pub parts: &'a [Part],
    pub children: Vec<Vec<usize>>,
    /// Each part's subtree, read once: how many parts it holds, how high and how low it reaches.
    pub below: Vec<(usize, f64, f64)>,
    /// How many vertices each part's subtree holds, read in the same pass.
    pub bulk: Vec<usize>,
    /// Whether each part's subtree branches anywhere, read in the same pass.
    pub forks: Vec<bool>,
}

impl<'a> Tree<'a> {
    /// The tree `parts` make, parents first, their bones `bones`.
    pub(super) fn new(bones: &'a [Bone], parts: &'a [Part]) -> Self {
        Self::linked(bones, parts, |_, _| true)
    }

    /// The tree `parts` make through the links `keep` keeps — a parent part and its child —, each
    /// part a link left out holds the root of a tree of its own.
    pub(super) fn linked(
        bones: &'a [Bone],
        parts: &'a [Part],
        keep: impl Fn(usize, usize) -> bool,
    ) -> Self {
        let parent = |at: usize| parts[at].parent.filter(|&p| keep(p, at));
        let mut children = vec![Vec::new(); parts.len()];
        for at in 0..parts.len() {
            if let Some(p) = parent(at) {
                children[p].push(at);
            }
        }
        let height = |part: &Part| bones[part.bone].origin[1];
        let mut below: Vec<(usize, f64, f64)> = parts
            .iter()
            .map(|part| (1, height(part), height(part)))
            .collect();
        let mut bulk: Vec<usize> = parts.iter().map(|part| part.points.len()).collect();
        let mut forks: Vec<bool> = children.iter().map(|of| of.len() > 1).collect();
        // Children before parents: a part's subtree is whole when the part is reached.
        for at in (0..parts.len()).rev() {
            if let Some(p) = parent(at) {
                let ((count, high, low), (n, h, l)) = (below[at], below[p]);
                below[p] = (n + count, h.max(high), l.min(low));
                bulk[p] += bulk[at];
                forks[p] |= forks[at];
            }
        }
        Tree {
            bones,
            parts,
            children,
            below,
            bulk,
            forks,
        }
    }

    pub(super) fn origin(&self, at: usize) -> [f64; 3] {
        self.bones[self.parts[at].bone].origin
    }

    /// Part `at` and every part under it.
    pub(super) fn subtree(&self, at: usize) -> Vec<usize> {
        let mut all = vec![at];
        let mut next = 0;
        while next < all.len() {
            all.extend(self.children[all[next]].iter().copied());
            next += 1;
        }
        all
    }

    /// Every part of the subtree of `at` given `role` in `into`.
    pub(super) fn give(&self, at: usize, role: Role, into: &mut [Role]) {
        for k in self.subtree(at) {
            into[k] = role;
        }
    }

    /// Where part `at`'s joint lies across part `from`'s up axis: its offset from `from`'s joint,
    /// its height left out.
    pub(super) fn level(&self, at: usize, from: usize) -> [f64; 3] {
        flat(sub(self.origin(at), self.origin(from)))
    }

    /// How far across part `at`'s joint lies from part `from`'s up axis.
    pub(super) fn off(&self, at: usize, from: usize) -> f64 {
        let level = self.level(at, from);
        dot(level, level).sqrt()
    }

    /// How far across the subtree of `at` reaches from part `from`'s up axis, and the part of it
    /// reaching that far, the first of those reaching as far (`at` where none lies off the axis).
    pub(super) fn farthest(&self, at: usize, from: usize) -> (f64, usize) {
        let far = |k: usize| (self.off(k, from), k);
        let farther = |best: (f64, usize), k: (f64, usize)| if k.0 > best.0 { k } else { best };
        self.subtree(at)
            .into_iter()
            .map(far)
            .fold((0.0, at), farther)
    }

    /// How far across the subtree of `at` reaches from part `from`'s up axis.
    pub(super) fn across(&self, at: usize, from: usize) -> f64 {
        self.farthest(at, from).0
    }

    /// The chains `of`, the one reaching lowest first, the first of two reaching as low.
    pub(super) fn lowest_first(&self, of: impl Iterator<Item = usize>) -> Vec<usize> {
        let mut low: Vec<(f64, usize)> = of.map(|c| (self.below[c].2, c)).collect();
        low.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        low.into_iter().map(|(_, c)| c).collect()
    }

    /// The chain from `at` down, each step to the child holding the most parts, the first of those
    /// holding as many.
    pub(super) fn chain(&self, at: usize) -> Vec<usize> {
        let mut chain = vec![at];
        while let Some(&next) = (self.children[*chain.last().unwrap_or(&at)].iter())
            .max_by_key(|&&c| (self.below[c].0, std::cmp::Reverse(c)))
        {
            chain.push(next);
        }
        chain
    }

    /// The child of `at` reaching highest.
    pub(super) fn highest(&self, at: usize) -> Option<usize> {
        self.children[at]
            .iter()
            .copied()
            .max_by(|&a, &b| self.below[a].1.total_cmp(&self.below[b].1))
    }
}
