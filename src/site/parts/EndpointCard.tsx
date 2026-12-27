import { useState } from "react";
import type { Endpoint } from "../content/endpoints.ts";

interface Result {
  status: number;
  ms: number;
  text: string;
}

const LONGEST = 3200;

/** One call. The safe ones have a button that makes it for real, against the demo match. */
export function EndpointCard({ endpoint: e }: { endpoint: Endpoint }) {
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const start = performance.now();
    try {
      let path = e.run!.path;
      if (path.includes("{last-3}"))
        path = path.replace("{last-3}", String((await (await fetch("/api/matches")).json()).matches[0].seq - 3));
      const res = await fetch(
        `/api${path}`,
        e.run!.body
          ? { method: e.method, headers: { "content-type": "application/json" }, body: JSON.stringify(e.run!.body) }
          : {},
      );
      const text = JSON.stringify(await res.json(), null, 2);
      setResult({
        status: res.status,
        ms: Math.round(performance.now() - start),
        text:
          text.length > LONGEST
            ? `${text.slice(0, LONGEST)}\n\n(${Math.round(text.length / 1024)} KB in all, cut short here)`
            : text,
      });
    } catch {
      setResult({ status: 0, ms: 0, text: "No answer. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="endpoint">
      <p className="endpoint-top">
        <span className={`method ${e.method.toLowerCase()}`}>{e.method}</span>
        <code>{e.path}</code>
        <span className="badge">{e.who}</span>
      </p>
      <p>{e.about}</p>
      {(e.send || e.reply) && (
        <dl>
          {e.send && (
            <div>
              <dt>Send</dt>
              <dd>
                <code>{e.send}</code>
              </dd>
            </div>
          )}
          {e.reply && (
            <div>
              <dt>Get back</dt>
              <dd>
                <code>{e.reply}</code>
              </dd>
            </div>
          )}
        </dl>
      )}
      {e.notes && (
        <ul>
          {e.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {e.run && (
        <div className="endpoint-run">
          <button type="button" className="btn quiet small" disabled={busy} onClick={() => void run()}>
            {busy ? "Running" : result ? "Run it again" : "Run it"}
          </button>
          {result && (
            <span role="status">
              {result.status ? (
                <>
                  <b className={result.status < 400 ? "is-good" : "is-bad"}>{result.status}</b> in {result.ms} ms
                </>
              ) : (
                "Failed"
              )}
            </span>
          )}
        </div>
      )}
      {result && (
        <pre tabIndex={0} aria-label={`Answer from ${e.path}`}>
          <code>{result.text}</code>
        </pre>
      )}
    </div>
  );
}
