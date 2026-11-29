import type { ColumnDef } from "./types.ts";

function norm(s: string): string {
  return s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Decides whether the first row of a pasted grid is a header row that names
 * the sheet's columns (matching `ColumnDef.header` or `key`, ignoring case,
 * full/half-width and surrounding whitespace). When it is, returns for each
 * pasted column the destination column index (`null` for a blank header cell,
 * which is skipped). Returns null when it is not a header row: needs at
 * least one data row below it, and every non-blank cell must match a column.
 * Repeated names map to successive same-named columns, left to right.
 */
export function matchHeaderRow(
  rows: string[][],
  columns: ColumnDef[] | undefined,
  cols: number,
): (number | null)[] | null {
  if (rows.length < 2 || !columns) return null;
  const byName = new Map<string, number[]>();
  for (let c = 0; c < Math.min(cols, columns.length); c++) {
    for (const name of [columns[c].header, columns[c].key]) {
      if (name === undefined || name.trim() === "") continue;
      const k = norm(name);
      const list = byName.get(k) ?? [];
      if (!list.includes(c)) list.push(c);
      byName.set(k, list);
    }
  }
  const used = new Set<number>();
  const targets: (number | null)[] = [];
  let matched = 0;
  for (const cell of rows[0]) {
    if (cell.trim() === "") {
      targets.push(null);
      continue;
    }
    const candidates = byName.get(norm(cell));
    const target = candidates?.find((c) => !used.has(c));
    if (target === undefined) return null;
    used.add(target);
    targets.push(target);
    matched++;
  }
  return matched > 0 ? targets : null;
}
