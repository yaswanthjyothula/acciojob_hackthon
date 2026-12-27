/** A cell that starts with = + - or @ would run as a formula in a spreadsheet, so it gets a leading quote. */
const cell = (value: unknown) => {
  const text = value == null ? "" : String(value);
  const formula = /^[=+@-]/.test(text) && Number.isNaN(Number(text));
  return `"${(formula ? `'${text}` : text).replaceAll('"', '""')}"`;
};

/** A spreadsheet file. `columns` is its first line, and says what to take from each row. */
export function toCsv(columns: string, rows: Record<string, unknown>[]) {
  const names = columns.split(",");
  return [names, ...rows.map((row) => names.map((name) => row[name]))]
    .map((line) => line.map(cell).join(","))
    .join("\r\n");
}
