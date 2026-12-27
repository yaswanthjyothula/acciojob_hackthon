import type { DataOverview } from "../../../shared/studio.ts";
import { useLoad } from "../../lib/hooks.ts";
import { Link } from "../../lib/nav.tsx";
import { agoText, Bones } from "../../ui/bits.tsx";
import { PageHead, Trouble } from "./Overview.tsx";

const size = (b: number) => (b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);
const show = (v: unknown) =>
  v === null || v === undefined || v === ""
    ? "–"
    : typeof v === "boolean"
      ? v
        ? "Yes"
        : "No"
      : typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v)
        ? new Date(v).toLocaleString("en-IN", {
            day: "numeric",
            month: "short",
            hour: "numeric",
            minute: "2-digit",
            second: "2-digit",
          })
        : String(v);

/** Where everything is stored, how much of it there is, and how long it is kept. */
export default function Data({ table }: { table?: string }) {
  const { data, error, reload } = useLoad<DataOverview>(table ? null : "/studio/data", 10_000);
  if (table) return <Table name={table} />;
  if (error && !data) return <Trouble message={error.message} again={reload} />;
  return (
    <>
      <PageHead
        title="Data"
        about="Where everything is stored, live from the database. Open a table to see its newest rows."
      />
      {!data ? (
        <Bones n={8} />
      ) : (
        <>
          <dl className="facts wide">
            <div>
              <dt>Stored in</dt>
              <dd>{data.store}</dd>
            </div>
            <div>
              <dt>Region</dt>
              <dd>{data.region === "ap-south-1" ? "Mumbai" : (data.region ?? "This computer")}</dd>
            </div>
            <div>
              <dt>Schema</dt>
              <dd>{data.schema}</dd>
            </div>
            <div>
              <dt>Size</dt>
              <dd className="num">{size(data.bytes)}</dd>
            </div>
          </dl>
          <ul className="tables">
            {data.tables.map((t) => (
              <li key={t.name}>
                <Link href={`/studio/data/${t.name}`}>
                  <strong>{t.label}</strong>
                  <span className="num">{t.rows.toLocaleString("en-IN")} rows</span>
                  <p>{t.about}</p>
                  <small>
                    {t.keep}
                    {t.last ? `. Last written ${agoText(t.last)}` : ""}
                  </small>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Table({ name }: { name: string }) {
  const { data, error, reload } = useLoad<{
    label: string;
    about: string;
    keep: string;
    columns: string[];
    rows: Record<string, unknown>[];
  }>(`/studio/data/${name}`, 5000);
  if (error && !data) return <Trouble message={error.message} again={reload} />;
  return (
    <>
      <PageHead title={data?.label ?? "Loading"} about={data ? `${data.about} ${data.keep}.` : undefined}>
        <Link className="btn quiet" href="/studio/data">
          All tables
        </Link>
      </PageHead>
      {!data ? (
        <Bones n={8} />
      ) : data.rows.length ? (
        <>
          <p className="hint">
            The newest {data.rows.length} rows of <code>krikbuzz.{name}</code>. Read only.
          </p>
          <div className="scroll-x raw" tabIndex={0} role="region" aria-label={`Rows of ${data.label}`}>
            <table>
              <thead>
                <tr>
                  {data.columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={i}>
                    {data.columns.map((c) => (
                      <td key={c}>
                        {c === "Colour" ? <span className="swatch" style={{ background: String(r[c]) }} /> : null}
                        {show(r[c])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="empty">This table is empty.</p>
      )}
    </>
  );
}
