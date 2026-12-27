import { toast } from "./hooks.ts";

export async function copy(text: string, said = "Copied.") {
  try {
    await navigator.clipboard.writeText(text);
    toast(said, "good");
  } catch {
    toast(`Copying isn't allowed here. The link is ${text}`);
  }
}

/** The phone's own share menu, or the clipboard where there isn't one. */
export async function share(title: string, url: string) {
  if (!navigator.share) return copy(url, "Link copied. Paste it anywhere.");
  try {
    await navigator.share({ title, url });
  } catch (err) {
    if ((err as Error).name !== "AbortError") await copy(url, "Link copied. Paste it anywhere.");
  }
}

export const whatsApp = (text: string, url: string) => `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
