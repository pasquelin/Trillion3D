//! Items found by position: a position's bits, their hash, and the lists of items at each.
use super::P;
use smallvec::SmallVec;
use std::hash::{Hash, Hasher};
use trillion3d_math::scalar::normalized_bits;
use trillion3d_math::sequence::random::murmur3_32;
use trillion3d_page_codec::hash::WordMap;

/// The bits of a position, a zero of either sign read as one.
fn key(p: P) -> [u32; 3] {
    p.map(normalized_bits)
}

/// The 32-bit Murmur hash of a position's bits: the order of a pair's two positions.
pub fn hash_position(p: P) -> u32 {
    murmur3_32(&key(p))
}

/// A position's bits as a map's key: hashed as two words, where an array of three hashes its
/// length and its bytes one by one past the first eight. Only a key's equality reaches what the
/// lists hold: a map of them is read by key alone.
#[derive(Clone, Copy, PartialEq, Eq)]
struct Key([u32; 3]);
impl Hash for Key {
    fn hash<H: Hasher>(&self, state: &mut H) {
        let [x, y, z] = self.0;
        state.write_u64(u64::from(x) | u64::from(y) << 32);
        state.write_u32(z);
    }
}

/// The items at one position, held in place up to a fan's worth: most positions list a few, so
/// listing, moving and taking them allocates nothing.
pub type Items = SmallVec<[u32; 8]>;

/// Items listed by position, oldest first: each position's newest is read first, as the items
/// were last listed.
#[derive(Default)]
pub struct ByPosition {
    lists: WordMap<Key, Items>,
}
impl ByPosition {
    pub fn add(&mut self, p: P, item: u32) {
        self.lists.entry(Key(key(p))).or_default().push(item);
    }
    pub fn remove(&mut self, p: P, item: u32) {
        if let Some(list) = self.lists.get_mut(&Key(key(p))) {
            if let Some(at) = list.iter().rposition(|&x| x == item) {
                list.remove(at);
            }
        }
    }
    /// The items at `p`, oldest first: read them backwards.
    pub fn at(&self, p: P) -> &[u32] {
        self.lists
            .get(&Key(key(p)))
            .map_or(&[], |list| list.as_slice())
    }
    /// Takes every item at `p` off the list, oldest first.
    pub fn take(&mut self, p: P) -> Items {
        self.lists.remove(&Key(key(p))).unwrap_or_default()
    }
}
