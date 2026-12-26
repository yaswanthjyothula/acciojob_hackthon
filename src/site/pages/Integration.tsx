import "../../styles/pages.css";
import { useLive } from "../../lib/live.ts";
import { useSession } from "../../lib/hooks.ts";
import { Link } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { integration, INTEGRATIONS } from "../content/integrations.ts";
import { withSite } from "../content/samples.ts";
import { CodeBlock } from "../parts/CodeBlock.tsx";
import { Stream } from "../previews/Stream.tsx";
import NotFound from "./NotFound.tsx";

const Demo = () => <Stream live={useLive("demo")} />;

/** What starts it, what it does, and how to connect it in three steps. */
export default function Integration({ tool }: { tool: string }) {
  const i = integration(tool);
  const session = useSession();
  if (!i) return <NotFound />;
  const inStudio = ["slack", "discord", "zapier", "webhooks"].includes(i.slug);
  const others = INTEGRATIONS.filter((x) => x !== i && (x.category === i.category || x.suggest)).slice(0, 3);
  return (
    <main id="content" className="int-page" tabIndex={-1}>
      <header className="kit-top">
        <div className="band page-head">
          <nav aria-label="You are here">
            <Link href="/integrations">Integrations</Link>
          </nav>
          <h1>
            <span className="int-mark" style={{ background: i.colour }} aria-hidden="true">
              {i.short}
            </span>
            {i.name}
          </h1>
          <p className="lede">{i.intro}</p>
          <div className="row">
            {inStudio ? (
              <Link className="btn primary big" href={session?.user.studio ? "/studio/connections" : "/signup"}>
                {session?.user.studio ? "Connect it in Studio" : "Sign up to connect it"}
              </Link>
            ) : (
              <a className="btn primary big" href="#steps">
                Set it up
              </a>
            )}
          </div>
        </div>
      </header>
      <div className="band int-body">
        <section>
          <h2>When this happens</h2>
          <ul className="facts-list">
            {i.triggers.map((t) => (
              <li key={t.name}>
                <strong>{t.name}</strong>
                {t.text}
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>This is what it does</h2>
          <ul className="facts-list">
            {i.actions.map((a) => (
              <li key={a.name}>
                <strong>{a.name}</strong>
                {a.text}
              </li>
            ))}
          </ul>
        </section>
        {i.slug === "obs" && (
          <section className="int-wide">
            <Demo />
          </section>
        )}
        <section id="steps" className="int-wide">
          <h2>Connect it in three steps</h2>
          <ol className="guide-steps">
            {i.steps.map((s) => (
              <li key={s.title}>
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                  {s.code && <CodeBlock code={withSite(s.code)} label={s.title} />}
                </div>
              </li>
            ))}
          </ol>
          {i.note && <p className="note">{i.note}</p>}
          <p>
            Stuck?{" "}
            <Link className="link" href="/support">
              Ask for help
            </Link>
            {inStudio && (
              <>
                {" "}
                or read about{" "}
                <Link className="link" href="/docs#webhooks">
                  what gets sent and how it is retried
                </Link>
              </>
            )}
            .
          </p>
        </section>
        <section className="int-wide">
          <h2>Connect something else</h2>
          <ul className="int-grid">
            {others.map((x) => (
              <li key={x.slug}>
                <Link href={`/integrations/${x.slug}`} className="int-card">
                  <span className="int-mark" style={{ background: x.colour }} aria-hidden="true">
                    {x.short}
                  </span>
                  <h3>{x.name}</h3>
                  <p>{x.about}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
