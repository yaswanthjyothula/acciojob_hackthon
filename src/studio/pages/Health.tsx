import type { Health as Data } from "../../../shared/studio.ts";
import { useLoad } from "../../lib/hooks.ts";
import { agoText, Bones } from "../../ui/bits.tsx";
import { PageHead, Trouble } from "./Overview.tsx";

const NAMES: Record<string, string> = {
  commentary: "Commentary",
  ask: "Ask the match",
  moderation: "Chat moderation",
  summary: "Innings summaries",
};

const PROVIDERS: Record<string, string> = { groq: "Groq", gemini: "Gemini", gateway: "Vercel AI Gateway" };
const secs = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);

/** Is the demo still beating, is the feed connected, and is the AI behaving? */
export default function Health() {
  const { data, error, reload } = useLoad<Data>("/studio/health", 3000);
  if (error && !data) return <Trouble message={error.message} again={reload} />;
  if (!data)
    return (
      <>
        <PageHead title="Health" />
        <Bones n={8} />
      </>
    );
  const { beat, ai } = data;
  const fine = beat.lastBallMs !== null && beat.lastBallMs < 4000;
  return (
    <>
      <PageHead title="Health">
        <span className={`badge ${fine ? "good" : "bad"}`}>
          {fine ? "The demo is bowling" : "The demo has stopped"}
        </span>
      </PageHead>
      <section>
        <h2>Live feed</h2>
        <dl className="facts wide">
          <div>
            <dt>Last demo ball</dt>
            <dd className="num">{secs(beat.lastBallMs)} ago</dd>
          </div>
          <div>
            <dt>Usual gap</dt>
            <dd className="num">{secs(beat.averageMs)}</dd>
          </div>
          <div>
            <dt>Longest gap, 10 minutes</dt>
            <dd className="num">{secs(beat.longestMs)}</dd>
          </div>
          <div>
            <dt>Watching</dt>
            <dd className="num">{data.watching}</dd>
          </div>
          <div>
            <dt>Servers awake</dt>
            <dd className="num">{data.instances}</dd>
          </div>
          <div>
            <dt>Carried by</dt>
            <dd>{data.bus}</dd>
          </div>
        </dl>
      </section>
      <section>
        <h2>AI, last 24 hours</h2>
        <p className="hint">
          {ai.providers.length
            ? `Using ${ai.providers.map((p) => PROVIDERS[p] ?? p).join(", then ")}. `
            : "No AI key is set, so the built-in writer does this work. "}
          A line is rejected when it holds a number, a name or a place the ball data doesn't, and is written again.
        </p>
        <dl className="answers">
          <div>
            <dt>Commentary</dt>
            <dd>
              {ai.written.ai} of the demo's last {ai.written.balls} balls have a line by the AI. It only writes while
              somebody is watching.
            </dd>
          </div>
          <div>
            <dt>Today's calls</dt>
            <dd>
              {ai.today.toLocaleString("en-IN")} of about {ai.allowed.toLocaleString("en-IN")}. The more are used, the
              more balls share one call.
            </dd>
          </div>
        </dl>
        {ai.features.length ? (
          <div className="scroll-x" tabIndex={0} role="region" aria-label="AI calls by job">
            <table>
              <thead>
                <tr>
                  <th>Job</th>
                  <th className="n">Calls</th>
                  <th className="n">Failed</th>
                  <th className="n">Rejected</th>
                  <th className="n">Average</th>
                </tr>
              </thead>
              <tbody>
                {ai.features.map((f) => (
                  <tr key={f.feature}>
                    <th>{NAMES[f.feature] ?? f.feature}</th>
                    <td className="n">{f.calls}</td>
                    <td className="n">{f.failed}</td>
                    <td className="n">{f.rejected}</td>
                    <td className="n">{secs(f.averageMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">No AI calls yet.</p>
        )}
      </section>
      <section>
        <h2>What fans asked</h2>
        {data.questions.length ? (
          <ul className="mod-list">
            {data.questions.map((q) => (
              <li key={q.id}>
                <div>
                  <p>
                    <strong>{q.question}</strong>
                    {q.refused && <span className="badge warn">Refused: not in the data</span>}
                    <small>
                      {agoText(q.at)}, {q.source === "ai" ? "worded by the AI" : "answered from the scorecard"}, {q.ms}{" "}
                      ms
                    </small>
                  </p>
                  <p className="said">{q.answer}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">Questions from "Ask the match" appear here.</p>
        )}
      </section>
    </>
  );
}
