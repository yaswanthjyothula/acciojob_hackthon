import type { ReactNode } from "react";
import { Footer } from "./Footer.tsx";
import { Navbar } from "./Navbar.tsx";

/** The frame around every public page. It stays in place while the page inside changes. */
export function SiteLayout({ path, children }: { path: string; children: ReactNode }) {
  return <div className={`site ${path === "/" ? "at-home" : ""}`}><a className="skip" href="#content">Skip to the page</a><Navbar />{children}<Footer /></div>;
}
