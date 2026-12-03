//! An element's locality links laid out from the links as they were made.
use trillion3d_math::sequence::rows::deal;

/// The links `made`, each (element, other), in the order made, over `count` elements: where each
/// element's start, then where the last ends, and the others, the last made first. A link made
/// twice counts once, when first made. Dealt to their elements, the links of each stay in the
/// order made, so no sort is needed.
pub(super) fn links_by_element(count: usize, made: &[(u32, u32)]) -> (Vec<u32>, Vec<u32>) {
    let dealt = made
        .iter()
        .map(|&(element, other)| (element as usize, other));
    let (mut start, mut others) = deal(count, dealt);
    // The element each other was last met by: the links of one element are met together.
    let mut met = vec![u32::MAX; count];
    let mut kept = 0;
    for element in 0..count {
        let (from, to) = (start[element] as usize, start[element + 1] as usize);
        start[element] = kept as u32;
        let first = kept;
        for at in from..to {
            let other = others[at];
            if std::mem::replace(&mut met[other as usize], element as u32) != element as u32 {
                others[kept] = other;
                kept += 1;
            }
        }
        others[first..kept].reverse();
    }
    start[count] = kept as u32;
    others.truncate(kept);
    (start, others)
}

#[cfg(test)]
mod tests {
    use super::*;
    use trillion3d_math::sequence::random::xorshift64;

    /// The same layout by sorting: each link with its rank, the first of each (element, other)
    /// kept, those of each element by falling rank.
    fn by_sorting(count: usize, made: &[(u32, u32)]) -> (Vec<u32>, Vec<u32>) {
        let mut ranked: Vec<(u32, u32, u32)> = (made.iter().enumerate())
            .map(|(when, &(element, other))| (element, other, when as u32))
            .collect();
        ranked.sort_unstable();
        ranked.dedup_by_key(|&mut (element, other, _)| (element, other));
        ranked.sort_unstable_by_key(|&(element, _, when)| (element, std::cmp::Reverse(when)));
        let mut start = vec![0; count + 1];
        for &(element, _, _) in &ranked {
            start[element as usize + 1] += 1;
        }
        for element in 0..count {
            start[element + 1] += start[element];
        }
        (start, ranked.iter().map(|&(_, other, _)| other).collect())
    }

    // Behaviour: the links dealt to their elements lay out as sorting them does: none, one, links
    // made again and again, elements with none between those with many.
    #[test]
    fn dealt_links_lay_out_as_sorted_ones() {
        assert_eq!(links_by_element(0, &[]), (vec![0], vec![]));
        assert_eq!(links_by_element(2, &[]), (vec![0, 0, 0], vec![]));
        assert_eq!(links_by_element(2, &[(1, 0)]), (vec![0, 0, 1], vec![0]));
        assert_eq!(
            links_by_element(3, &[(0, 1), (0, 2), (0, 1), (2, 1), (0, 2)]),
            (vec![0, 2, 2, 3], vec![2, 1, 1])
        );
        let mut state = 0x9e37_79b9_u64;
        for case in 0..2000 {
            let count = 1 + case % 40;
            let links = xorshift64(&mut state) as usize % (count * 6);
            let made: Vec<(u32, u32)> = (0..links)
                .map(|_| {
                    let word = xorshift64(&mut state);
                    let element = word % count as u64;
                    ((element & !1) as u32, ((word >> 32) % count as u64) as u32)
                })
                .collect();
            assert_eq!(links_by_element(count, &made), by_sorting(count, &made));
        }
    }
}
