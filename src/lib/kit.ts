/** The site wears the batting side's kit. A scorer can pick any colour, so each use is checked for contrast. */
const INK = "#1b1a4b";

const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb: number[]) =>
  `#${rgb
    .map((n) =>
      Math.round(Math.min(255, Math.max(0, n)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
const mix = (a: string, b: string, k: number) => toHex(parts(a).map((n, i) => n + (parts(b)[i]! - n) * k));

function luminance(hex: string) {
  const [r, g, b] = parts(hex).map((n) => {
    const v = n / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
/** Ink or white, whichever is easier to read on this colour. */
export const inkOn = (colour: string) => (contrast(colour, INK) >= contrast(colour, "#ffffff") ? INK : "#ffffff");
/** The same hue, dark enough for words on white. */
export function deepen(colour: string) {
  let k = 0;
  while (contrast(mix(colour, "#000000", k), "#ffffff") < 5.2 && k < 1) k += 0.04;
  return mix(colour, "#000000", k);
}
/** The same hue, light enough to stand out on ink. */
export function lighten(colour: string) {
  let k = 0;
  while (contrast(mix(colour, "#ffffff", k), INK) < 5 && k < 1) k += 0.05;
  return mix(colour, "#ffffff", k);
}

export function kitStyle(colour: string) {
  return {
    "--kit": colour,
    "--kit-ink": inkOn(colour),
    "--kit-deep": deepen(colour),
    "--kit-wash": mix(colour, "#ffffff", 0.87),
    "--kit-light": lighten(colour),
  };
}
let worn = "";
export function wearKit(batting: string, bowling: string) {
  if (worn === batting + bowling || !/^#[0-9a-f]{6}$/i.test(batting + "")) return;
  worn = batting + bowling;
  const root = document.documentElement.style;
  for (const [name, value] of Object.entries(kitStyle(batting))) root.setProperty(name, value);
  root.setProperty("--kit2", bowling);
}
/** The colour of the phone's own address bar. */
export const paintBar = (colour: string) =>
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", colour);
