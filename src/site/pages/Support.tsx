import "../../styles/company.css";
import "../../styles/utility.css";
import { Link } from "../../ui/bits.tsx";
import { FAQ } from "../content/faq.tsx";
import { ContactForm } from "../parts/ContactForm.tsx";

export default function Support() {
  return (
    <main id="content" className="help" tabIndex={-1}>
      <div className="band">
        <header className="page-head">
          <h1>How can we help?</h1>
          <p className="lede">The questions we expect most, and a form that reaches a person for the rest.</p>
        </header>
        <div className="help-both">
          <div className="help-lists">
            {FAQ.map(({ who, items }) => (
              <section key={who}>
                <h2>{who}</h2>
                {items.map(([q, a]) => (
                  <details key={q} className="fold">
                    <summary>{q}</summary>
                    <p>{a}</p>
                  </details>
                ))}
              </section>
            ))}
          </div>
          <aside className="help-form" id="ask">
            <h2>Ask us</h2>
            <p>
              We answer within three working days. If something is broken, look at the{" "}
              <Link className="link" href="/status">
                system status
              </Link>{" "}
              first.
            </p>
            <ContactForm
              kind="support"
              label="What do you need?"
              hint="A link to the match helps, if it's about one."
              button="Send"
              done="Thank you for writing."
            />
          </aside>
        </div>
      </div>
    </main>
  );
}
