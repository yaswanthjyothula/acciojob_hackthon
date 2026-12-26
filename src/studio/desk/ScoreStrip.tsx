import { chase, oversText, runRate } from "../../../shared/cricket.ts";
import type { Desk } from "../../../shared/desk.ts";
import { Crest } from "../../ui/bits.tsx";

/** The score, and the two numbers that matter most at this point of the innings. */
export function ScoreStrip({ desk }: { desk: Desk }) {
  const t = desk.teams[desk.batting ?? desk.home]!;
  const { score } = desk;
  const c = chase(
    {
      runs: score.runs,
      wickets: score.wickets,
      legalBalls: score.legalBalls,
      overs: "",
      runRate: 0,
      target: score.target,
    },
    desk.overs,
  );
  const now = runRate(score.runs, score.legalBalls);
  const left = desk.overs * 6 - score.legalBalls;
  return (
    <section className="score-strip" aria-label="Score">
      <Crest team={t} />
      <p className="total">
        <span className="sr">{t.name} </span>
        <b>
          {score.runs}
          <i>/</i>
          {score.wickets}
        </b>
        <small className="num">
          {oversText(score.legalBalls)} of {desk.overs} overs
        </small>
      </p>
      <dl>
        <div>
          <dt>Run rate</dt>
          <dd className="num">{now.toFixed(2)}</dd>
        </div>
        {desk.phase !== "live" ? (
          <>
            {score.target && (
              <div>
                <dt>Target</dt>
                <dd className="num">{score.target}</dd>
              </div>
            )}
            <div>
              <dt>Extras</dt>
              <dd className="num">{score.extras}</dd>
            </div>
          </>
        ) : c ? (
          <>
            <div>
              <dt>Need</dt>
              <dd className="num">
                {c.need} off {c.ballsLeft}
              </dd>
            </div>
            <div>
              <dt>Required</dt>
              <dd className="num">{c.requiredRate.toFixed(2)}</dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt>Heading for</dt>
              <dd className="num">{score.legalBalls >= 6 ? Math.round(score.runs + (now * left) / 6) : "–"}</dd>
            </div>
            <div>
              <dt>Extras</dt>
              <dd className="num">{score.extras}</dd>
            </div>
          </>
        )}
      </dl>
    </section>
  );
}
