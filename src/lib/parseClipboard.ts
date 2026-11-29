/** Placeholder for <br> while whitespace is collapsed. */
const BR = "\uE000";

function normalizeRows(rows: string[][]): string[][] {
  const maxCols = Math.max(0, ...rows.map((row) => row.length));
  return rows.map((row) => row.concat(Array(maxCols - row.length).fill("")));
}

export type TableCell = { text: string; colspan: number; rowspan: number };

const MAX_SPAN = 1000;

/**
 * Places <td>/<th> cells on a rectangular grid honouring colspan and
 * rowspan: a spanning cell's text goes in its top-left slot and the slots it
 * covers are left blank, so cells to the right of / below a merged cell stay
 * in their true columns instead of shifting left.
 */
export function layoutTableCells(trs: TableCell[][]): string[][] {
  const out: string[][] = trs.map(() => []);
  // Columns already claimed in each row by a rowspan from an earlier row.
  const taken: Set<number>[] = trs.map(() => new Set());
  trs.forEach((cells, r) => {
    let c = 0;
    for (const cell of cells) {
      while (taken[r].has(c)) c++;
      const colspan = Math.min(Math.max(1, cell.colspan || 1), MAX_SPAN);
      const rowspan = Math.min(Math.max(1, cell.rowspan || 1), MAX_SPAN, trs.length - r);
      for (let dr = 0; dr < rowspan; dr++) {
        for (let dc = 0; dc < colspan; dc++) {
          if (dr > 0) taken[r + dr].add(c + dc);
          out[r + dr][c + dc] = dr === 0 && dc === 0 ? cell.text : "";
        }
      }
      c += colspan;
    }
  });
  // Fill holes (slots claimed by a span but never reached) with blanks.
  return out.map((row) => Array.from(row, (v) => v ?? ""));
}

/**
 * External spreadsheets — Google Sheets in particular — put a text/html
 * <table> flavor on the clipboard alongside text/plain when you copy a
 * range from the actual web page (as opposed to copying from a native app).
 * Parsing that table preserves the 2D structure directly instead of
 * guessing a delimiter, so it's tried first.
 */
function parseHtmlTable(html: string): string[][] | null {
  if (!html.includes("<table")) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const table = doc.querySelector("table");
  if (!table) return null;
  // Only rows belonging to this table, not to tables nested inside cells.
  const trs = Array.from(table.querySelectorAll("tr")).filter(
    (tr) => tr.closest("table") === table,
  );
  if (trs.length === 0) return null;
  const spans: TableCell[][] = trs.map((tr) => {
    const out: TableCell[] = [];
    for (const cell of Array.from(tr.querySelectorAll("td, th"))) {
      if (cell.closest("tr") !== tr) continue;
      for (const br of Array.from(cell.querySelectorAll("br"))) br.replaceWith(BR);
      // HTML collapses source whitespace (Excel wraps long cells mid-text), so
      // do the same; only <br> is a real line break. NBSP is kept as data.
      const text = (cell.textContent ?? "")
        .replace(/[ \t\r\n\f]+/g, " ")
        .replace(/ ?\uE000 ?/g, "\n")
        .trim();
      out.push({
        text,
        colspan: Number.parseInt(cell.getAttribute("colspan") ?? "1", 10),
        rowspan: Number.parseInt(cell.getAttribute("rowspan") ?? "1", 10),
      });
    }
    return out;
  });
  const rows = layoutTableCells(spans);
  return rows.some((row) => row.length > 0) ? rows : null;
}

/**
 * Plain-text fallback: tab-separated rows (what Excel/Sheets write) with
 * RFC4180-style double-quoting so cells may contain tabs, newlines and
 * quotes. Commas are never treated as separators, so a one-column value
 * like a multi-select "Apple, Banana" stays in one cell.
 */
function parseDelimitedText(text: string): string[][] | null {
  // Excel and friends terminate the last row with a newline; don't turn it into an extra row.
  const src = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n$/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let cellStart = true;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"' && cellStart) {
      inQuotes = true;
      cellStart = false;
    } else if (ch === "\t") {
      row.push(cell);
      cell = "";
      cellStart = true;
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      cellStart = true;
    } else {
      cell += ch;
      cellStart = false;
    }
  }
  if (cell !== "" || row.length > 0 || rows.length === 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.length > 0 ? rows : null;
}

/**
 * Parses a paste ClipboardEvent's DataTransfer into a grid of raw strings,
 * preferring an HTML <table> flavor over plain text when both are present.
 * Type conversion is left to the caller, which knows each target cell's rule.
 */
export function parseClipboardData(clipboardData: DataTransfer): string[][] | null {
  const html = clipboardData.getData("text/html");
  let rows: string[][] | null = html ? parseHtmlTable(html) : null;

  if (!rows) {
    const text = clipboardData.getData("text/plain");
    rows = text ? parseDelimitedText(text) : null;
  }

  if (!rows || rows.length === 0) return null;
  return normalizeRows(rows);
}
