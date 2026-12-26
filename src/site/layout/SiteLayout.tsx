import { useEffect, type ReactNode } from "react";
import { useBoard } from "../../lib/board.ts";
import { paintBar } from "../../lib/kit.ts";
import { Footer } from "./Footer.tsx";
import { Navbar } from "./Navbar.tsx";

/** These pages open in the batting side's colour, so the bar above them wears it too. */
const IN_KIT = /^\/(|features|solutions\/.+|integrations.*|about)$/;

/** The frame around every public page. It stays in place while the page inside changes. */
export function SiteLayout({ path, children }: { path: string; children: ReactNode }) {
  const inKit = IN_KIT.test(path);
  const kit = useBoard()?.[0]?.batting.colour;
  useEffect(() => {
    paintBar(inKit && kit ? kit : "#ffffff");
  }, [inKit, kit]);
  return (
    <div className={`site ${inKit ? "in-kit" : ""}`}>
      <a className="skip" href="#content">
        Skip to the page
      </a>
      <Navbar />
      {children}
      <Footer />
    </div>
  );
}
