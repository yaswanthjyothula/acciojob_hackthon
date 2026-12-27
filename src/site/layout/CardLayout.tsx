import type { ReactNode } from "react";

/** One centred card for signing up, logging in and other short jobs. Something can stand beside it. */
export function CardLayout({
  title,
  about,
  children,
  beside,
  below,
}: {
  title: string;
  about?: ReactNode;
  children: ReactNode;
  beside?: ReactNode;
  below?: ReactNode;
}) {
  return (
    <main id="content" className="card-page" tabIndex={-1}>
      <div className={beside ? "card-pair" : "card-one"}>
        <section className="card">
          <h1>{title}</h1>
          {about && <p className="muted">{about}</p>}
          {children}
        </section>
        {beside}
      </div>
      {below && <div className="card-below">{below}</div>}
    </main>
  );
}
