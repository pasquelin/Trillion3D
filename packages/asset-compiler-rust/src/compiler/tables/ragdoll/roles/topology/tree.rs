//! The tree the parts make, parents first, and where each part's bone stands.
use super::{Bone, Part, UP};
use trillion3d_math::vector::vecn::{dot, sub};

/// The tree of parts, and where each part's bone stands.
pub(super) struct Tree<'a> {
    bones: &'a [Bone],
    pub parts: &'a [Part],
    pub children: Vec<Vec<usize>>,
    /// Each part's subtree, read once: how many parts it holds, how high and how low it reaches.
    pub below: Vec<(usize, f64, f64)>,
}

impl<'a> Tree<'a> {
    /// The tree `parts` make, parents first, their bones `bones`.
    pub(super) fn new(bones: &'a [Bone], parts: &'a [Part]) -> Self {
        let mut children = vec![Vec::new(); parts.len()];
        for (at, part) in parts.iter().enumerate() {
            if let Some(parent) = part.parent {
                children[parent].push(at);
            }
        }
        let height = |part: &Part| bones[part.bone].origin[1];
        let mut below: Vec<(usize, f64, f64)> = parts
            .iter()
            .map(|part| (1, height(part), height(part)))
            .collect();
        // Children before parents: a part's subtree is whole when the part is reached.
        for (at, part) in parts.iter().enumerate().rev() {
            if let Some(parent) = part.parent {
                let ((count, high, low), (n, h, l)) = (below[at], below[parent]);
                below[parent] = (n + count, h.max(high), l.min(low));
            }
        }
        Tree {
            bones,
            parts,
            children,
            below,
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

    /// Where part `at`'s joint lies across part `from`'s up axis: its offset from `from`'s joint,
    /// its height left out.
    pub(super) fn level(&self, at: usize, from: usize) -> [f64; 3] {
        let off = sub(self.origin(at), self.origin(from));
        sub(off, UP.map(|u| u * dot(off, UP)))
    }

    /// How far across part `at`'s joint lies from part `from`'s up axis.
    pub(super) fn off(&self, at: usize, from: usize) -> f64 {
        let level = self.level(at, from);
        dot(level, level).sqrt()
    }

    /// How far across the subtree of `at` reaches from part `from`'s up axis.
    pub(super) fn across(&self, at: usize, from: usize) -> f64 {
        let far = |k: usize| self.off(k, from);
        self.subtree(at).into_iter().map(far).fold(0.0, f64::max)
    }

    /// The chain from `at` down, each step to the child holding the most parts.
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
