import { Component, lazy, Suspense, useEffect, type ComponentType, type ReactNode } from "react";
import { refreshSession } from "../lib/api.ts";
import { go, onPreload, usePath } from "../lib/nav.tsx";
import { AuthDialog } from "../ui/Auth.tsx";
import { Bones, Toasts } from "../ui/bits.tsx";
import { SiteLayout } from "../site/layout/SiteLayout.tsx";
import { pageInfo } from "./pages.ts";

// Each page takes the parts of its own address, and no two take the same ones.
// oxlint-disable-next-line typescript/no-explicit-any
type Page = ComponentType<any>;
type Load = () => Promise<{ default: Page }>;
interface Route {
  at: RegExp;
  load: Load;
  View: Page;
  /** Whether the page sits between the shared Navbar and Footer. */
  site: boolean;
  props(m: RegExpMatchArray, path: string): object;
}

const route = (at: RegExp, load: Load, site = true, props: Route["props"] = () => ({})): Route => ({
  at,
  load,
  View: lazy(load),
  site,
  props,
});

const one =
  (name: string): Route["props"] =>
  (m) => ({ [name]: m[1] });

/** Which address opens which page. Each page's code is fetched when it is first needed. The first match wins. */
const ROUTES: Route[] = [
  route(/^\/$/, () => import("../site/pages/home/Home.tsx")),
  route(/^\/match\/([\w-]+)$/, () => import("../fan/match/Match.tsx"), false, one("id")),
  route(
    /^\/match\/([\w-]+)\/(\d+)$/,
    () => import("../fan/match/Result.tsx"),
    true,
    (m) => ({ id: m[1], fixture: Number(m[2]) }),
  ),
  route(/^\/matches$/, () => import("../site/pages/Matches.tsx")),
  route(/^\/overlay\/([\w-]+)$/, () => import("../fan/overlay/Overlay.tsx"), false, one("id")),
  route(/^\/me$/, () => import("../fan/account/Me.tsx")),
  route(
    /^\/studio(\/.*)?$/,
    () => import("../studio/Studio.tsx"),
    false,
    (_, path) => ({ path }),
  ),
  route(/^\/features$/, () => import("../site/pages/Features.tsx")),
  route(/^\/solutions\/([\w-]+)$/, () => import("../site/pages/Solution.tsx"), true, one("slug")),
  route(/^\/integrations$/, () => import("../site/pages/Integrations.tsx")),
  route(/^\/integrations\/([\w-]+)$/, () => import("../site/pages/Integration.tsx"), true, one("tool")),
  route(/^\/docs$/, () => import("../site/pages/Docs.tsx")),
  route(/^\/changelog$/, () => import("../site/pages/Changelog.tsx")),
  route(/^\/security$/, () => import("../site/pages/Security.tsx")),
  route(/^\/status$/, () => import("../site/pages/Status.tsx")),
  route(/^\/about$/, () => import("../site/pages/About.tsx")),
  route(/^\/support$/, () => import("../site/pages/Support.tsx")),
  route(
    /^\/(privacy|terms|acceptable-use|dpa|subprocessors)$/,
    () => import("../site/pages/Legal.tsx"),
    true,
    one("doc"),
  ),
  route(/^\/(signup|login)$/, () => import("../site/pages/SignIn.tsx"), true, one("mode")),
  route(/^\/reset-password$/, () => import("../site/pages/ResetPassword.tsx")),
  route(/^\/demo$/, async () => ({ default: () => <Moved to="/match/demo" /> })),
  route(/^\/unsubscribe$/, () => import("../site/pages/Unsubscribe.tsx")),
];

const LOST = route(/^/, () => import("../site/pages/NotFound.tsx"));
const find = (path: string) => {
  const clean = path.replace(/(.)\/+$/, "$1");
  return { clean, to: ROUTES.find((r) => r.at.test(clean)) ?? LOST };
};
onPreload((path) => find(path).to.load());

/** An address that now opens another page. */
function Moved({ to }: { to: string }) {
  useEffect(() => void go(to, { replace: true }), [to]);
  return null;
}

/** Keeps one broken page from taking the whole app down with it. */
class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="message" id="content">
        <h1>This page stopped working</h1>
        <p>Reload it to pick things up where they are now.</p>
        <button className="btn primary" onClick={() => location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}

export function App() {
  const path = usePath();
  const { clean, to } = find(path);
  const { View } = to;
  useEffect(() => void refreshSession(), []);
  useEffect(() => {
    const page = pageInfo(clean);
    if (page) document.title = page.title;
    else if (to === LOST) document.title = "Page not found | Krikbuzz Live";
  }, [clean, to]);
  const page = (
    <Safe key={to.at.source}>
      <Suspense
        fallback={
          <main className="message waiting" id="content">
            <Bones n={6} />
          </main>
        }
      >
        <View key={to.at.source.includes("(") ? clean : ""} {...to.props(clean.match(to.at)!, clean)} />
      </Suspense>
    </Safe>
  );
  return (
    <>
      {to.site ? <SiteLayout path={clean}>{page}</SiteLayout> : page}
      <AuthDialog />
      <Toasts />
    </>
  );
}
