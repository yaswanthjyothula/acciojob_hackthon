import { copy } from "../../lib/share.ts";

/** Something to copy: a command, a program or a reply. */
export const CodeBlock = ({ code, label }: { code: string; label?: string }) => (
  <div className="code">
    <button
      type="button"
      className="btn small"
      aria-label={`Copy ${label ?? "this code"}`}
      onClick={() => void copy(code)}
    >
      Copy
    </button>
    <pre tabIndex={0} aria-label={label ?? "Code"}>
      <code>{code}</code>
    </pre>
  </div>
);
