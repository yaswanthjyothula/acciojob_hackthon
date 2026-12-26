import { renderSVG } from "uqr";

/** A code to scan, drawn in the browser. Nothing is sent to a QR service. */
export const Qr = ({ text }: { text: string }) => (
  <div
    className="qr"
    role="img"
    aria-label={`QR code for ${text}`}
    dangerouslySetInnerHTML={{ __html: renderSVG(text, { border: 1, blackColor: "#1b1a4b" }) }}
  />
);
