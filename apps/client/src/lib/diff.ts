export interface DiffPart {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

const MAX_CELLS = 4_000_000;

/** Longest-common-subsequence diff over tokens, with neighbouring parts of a kind joined. */
function diff(before: string[], after: string[], joiner: string): DiffPart[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let endA = before.length;
  let endB = after.length;
  while (endA > start && endB > start && before[endA - 1] === after[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  const rows = endA - start;
  const columns = endB - start;
  const parts: DiffPart[] = [];
  const push = (kind: DiffPart['kind'], text: string) => {
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += joiner + text;
    else parts.push({ kind, text });
  };

  for (let i = 0; i < start; i += 1) push('same', before[i]);
  if (rows * columns > MAX_CELLS) {
    // Too different to align cheaply: show the whole block as replaced.
    for (let i = start; i < endA; i += 1) push('removed', before[i]);
    for (let j = start; j < endB; j += 1) push('added', after[j]);
  } else {
    const width = columns + 1;
    const table = new Uint32Array((rows + 1) * width);
    for (let i = rows - 1; i >= 0; i -= 1) {
      for (let j = columns - 1; j >= 0; j -= 1) {
        table[i * width + j] =
          before[start + i] === after[start + j]
            ? table[(i + 1) * width + j + 1] + 1
            : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < rows || j < columns) {
      if (i < rows && j < columns && before[start + i] === after[start + j]) {
        push('same', before[start + i]);
        i += 1;
        j += 1;
      } else if (i < rows && (j === columns || table[(i + 1) * width + j] >= table[i * width + j + 1])) {
        push('removed', before[start + i]);
        i += 1;
      } else {
        push('added', after[start + j]);
        j += 1;
      }
    }
  }
  for (let i = endA; i < before.length; i += 1) push('same', before[i]);
  return parts;
}

/** What changed between two texts, line by line. */
export const diffLines = (before: string, after: string): DiffPart[] =>
  diff(before ? before.split('\n') : [], after ? after.split('\n') : [], '\n');
