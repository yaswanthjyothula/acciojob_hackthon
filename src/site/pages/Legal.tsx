import { acceptableUse } from "../content/legal/acceptable-use.tsx";
import { dpa } from "../content/legal/dpa.tsx";
import { privacy } from "../content/legal/privacy.tsx";
import { subprocessors } from "../content/legal/subprocessors.tsx";
import { terms } from "../content/legal/terms.tsx";
import { LegalLayout } from "../layout/LegalLayout.tsx";
import NotFound from "./NotFound.tsx";

const DOCS: Record<string, Parameters<typeof LegalLayout>[0]> = {
  privacy,
  terms,
  "acceptable-use": acceptableUse,
  dpa,
  subprocessors,
};

/** One layout for every legal document. The words are in content/legal. */
export default function Legal({ doc }: { doc: string }) {
  const found = DOCS[doc];
  return found ? <LegalLayout key={doc} {...found} /> : <NotFound />;
}
