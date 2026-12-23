// The chapters of a video, from the data YouTube sends for its page.

const at = (one: unknown, ...path: string[]): unknown => path.reduce((inside, name) => (inside as Record<string, unknown> | null | undefined)?.[name], one);

/** Those of the person who made the video, and those YouTube found itself. */
const KINDS = ['DESCRIPTION_CHAPTERS', 'AUTO_CHAPTERS'];

/**
 * Where the chapters begin, in seconds. Empty for a video without any, and null when the data is not
 * about the page of a video at all.
 */
export function chaptersIn(answer: unknown): number[] | null {
  if (Array.isArray(answer)) {
    for (const one of answer) {
      const found = chaptersIn(one);
      if (found) return found;
    }
    return null;
  }
  const page = at(answer, 'watchNextResponse') ?? answer;
  if (!at(page, 'playerOverlays')) return null;
  const bar = at(page, 'playerOverlays', 'playerOverlayRenderer', 'decoratedPlayerBarRenderer', 'decoratedPlayerBarRenderer', 'playerBar', 'multiMarkersPlayerBarRenderer');
  const kinds = at(bar, 'markersMap');
  const own = Array.isArray(kinds) ? kinds.find((one) => KINDS.includes(at(one, 'key') as string)) : undefined;
  const chapters = at(own, 'value', 'chapters');
  if (!Array.isArray(chapters) || !chapters.length) return [];
  const starts = chapters.map((one) => Number(at(one, 'chapterRenderer', 'timeRangeStartMillis') ?? 0) / 1000);
  return starts[0] === 0 ? starts : [0, ...starts];
}

/** This long into a chapter, going back means its start. Before that, it means the chapter before. */
const JUST_BEGUN = 3;

/** Where the next chapter begins, or this one or the one before, seen from a time. */
export function chapterFrom(starts: number[], now: number, next: boolean): number | undefined {
  if (next) return starts.find((start) => start > now + 0.5);
  return starts.findLast((start) => start < now - JUST_BEGUN) ?? starts[0];
}
