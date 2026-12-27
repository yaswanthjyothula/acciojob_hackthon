import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { flushSync } from "react-dom";
import { createStore, useStore } from "./store.ts";

/** Moving between pages without reloading. Which page an address opens is decided in src/app/App.tsx. */
const path = createStore(location.pathname);
addEventListener("popstate", () => path.set(location.pathname));
export const usePath = () => useStore(path);

let load: (path: string) => Promise<unknown> = async () => {};
/** Lets a link fetch its page's code before it is needed. */
export const onPreload = (fn: typeof load) => {
  load = fn;
};

function show(to: string, how: "pushState" | "replaceState") {
  history[how](null, "", to);
  const change = () => flushSync(() => path.set(location.pathname));
  const { hash } = location;
  const land = () => {
    const at = hash && document.getElementById(decodeURIComponent(hash.slice(1)));
    if (at) at.scrollIntoView();
    else scrollTo(0, 0);
  };
  if (!document.startViewTransition || document.hidden) {
    change();
    return land();
  }
  const turn = document.startViewTransition(() => {
    change();
    land();
  });
  turn.ready.catch(() => {}); // on a slow phone the browser gives up on the animation. The page is there all the same
}

export async function go(to: string, { replace = false } = {}) {
  await Promise.race([
    load(new URL(to, location.href).pathname).catch(() => {}),
    new Promise((r) => setTimeout(r, 1200)),
  ]);
  show(to, replace ? "replaceState" : "pushState");
}

/** A normal link, except that pages of this site open in place. */
export function Link({ href, onClick, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const here = usePath();
  const warm = () => void load(href.split(/[?#]/)[0]!).catch(() => {});
  return (
    <a
      href={href}
      aria-current={here === href ? "page" : undefined}
      onPointerEnter={warm}
      onTouchStart={warm}
      onFocus={warm}
      {...rest}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button || rest.target) return;
        e.preventDefault();
        void go(href);
      }}
    >
      {children}
    </a>
  );
}
