// Heading destinations belong to one presentation, not to the source or its permissions.
import type { Profile } from './policy';

export function headingIds(profile: Profile): (text: string) => string {
  const suffixes = new Map<string, number>();
  return text => {
    const lower = text.toLowerCase();
    // GitHub counts each ordinary space, even on either side of discarded punctuation.
    // CommonMark doesn't specify IDs; retain the reader's existing compact spelling there.
    const base = (profile !== 'commonmark'
      ? lower.replace(/[^\p{Alphabetic}\p{M}\p{Nd}\p{Pc} -]/gu, '').replaceAll(' ', '-')
      : lower.replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-')) || 'heading';
    let id = base, suffix = suffixes.get(base) ?? 0;
    while (suffixes.has(id)) id = `${base}-${++suffix}`;
    suffixes.set(id, 0);
    suffixes.set(base, suffix);
    return id;
  };
}
