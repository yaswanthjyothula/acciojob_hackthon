import "@fontsource/khand/latin-500.css";
import "@fontsource/khand/latin-600.css";
import "@fontsource/hind/latin-400.css";
import "@fontsource/hind/latin-500.css";
import "@fontsource/hind/latin-600.css";
import "./styles/base.css";
import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import Landing from "./fan/landing/Landing.tsx";
import { startServiceWorker } from "./lib/device.ts";
import { usePath } from "./lib/hooks.ts";
import Match from "./fan/match/Match.tsx";
import { AuthDialog } from "./ui/Auth.tsx";
import { Toasts } from "./ui/bits.tsx";

class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    if (!this.state.broken) return this.props.children;
    return <main className="message"><h1>This page stopped working</h1><p>Reload it to pick the match up where it is now.</p><button className="btn primary" onClick={() => location.reload()}>Reload</button></main>;
  }
}

function App() {
  const id = usePath().match(/^\/match\/([\w-]+)\/?$/)?.[1];
  return <Safe>{id ? <Match key={id} id={id} /> : <Landing />}<AuthDialog /><Toasts /></Safe>;
}

createRoot(document.getElementById("root")!).render(<App />);
startServiceWorker();
