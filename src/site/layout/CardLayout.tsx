import type { ReactNode } from "react";

/** One centred card for signing up, logging in and other short jobs. */
export function CardLayout({
  title,
  about,
  children,
  below,
}: {
  title: string;
  about?: ReactNode;
  children: ReactNode;
  below?: ReactNode;
}) {
  return (
    <main id="content" className="card-page" tabIndex={-1}>
      <section className="card">
        <h1>{title}</h1>
        {about && <p className="muted">{about}</p>}
        {children}
      </section>
      {below && <div className="card-below">{below}</div>}
    </main>
  );
}
