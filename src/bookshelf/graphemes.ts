export function graphemes(text: string): string[] {
  if (typeof Intl.Segmenter === 'function') {
    return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (part) => part.segment);
  }
  const result: string[] = [];
  for (const char of text) {
    const last = result[result.length - 1];
    if (last && (/\p{M}|[\u200c\u200d]/u.test(char) || /[\u094d\u200c\u200d]$/u.test(last))) result[result.length - 1] += char;
    else result.push(char);
  }
  return result;
}
