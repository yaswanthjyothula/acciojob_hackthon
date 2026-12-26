import type { ReactNode } from "react";

/** On a phone each row becomes a short block. `labels` says which columns then need their heading in front. */
export function Table({ head, rows, labels = [] }: { head?: string[]; rows: ReactNode[][]; labels?: number[] }) {
  return (
    <div className="scroll-x by-row">
      <table>
        {head && (
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((cells, r) => (
            <tr key={r}>
              {cells.map((c, i) =>
                i ? (
                  <td key={i} data-label={labels.includes(i) ? head?.[i] : undefined}>
                    {c}
                  </td>
                ) : (
                  <th key={i} scope="row">
                    {c}
                  </th>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
