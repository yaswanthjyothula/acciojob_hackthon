import { useState, type FormEvent } from "react";
import type { Desk } from "../../../shared/desk.ts";
import type { DeskReply, Scorer } from "../../../shared/studio.ts";
import { api, download, type ApiError } from "../../lib/api.ts";
import { toast, useSession } from "../../lib/hooks.ts";
import { go } from "../../lib/nav.tsx";
import { copy, share, whatsApp } from "../../lib/share.ts";
import { Icon } from "../../ui/icons.tsx";
import { Menu } from "../../ui/Menu.tsx";
import { Qr } from "../../ui/Qr.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import type { DeskStore, Press } from "./store.ts";

type Open = "share" | "details" | "scorers" | "revise" | "close" | "abandon" | "archive" | "limit" | null;

/** A moment as a date field wants it: on this device's clock, and without a time zone. */
const onThisClock = (iso: string) => {
  const at = new Date(iso);
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** Whether strangers can find the match too. The link works either way. */
function Listing({
  now,
  admin,
  busy,
  onSet,
}: {
  now: DeskReply["listing"];
  admin: boolean;
  busy: boolean;
  onSet(listed: boolean, said: string): void;
}) {
  const [text, button, listed, said] =
    now === "public"
      ? ([
          "Anyone can find this match on our Matches page.",
          "Take it off",
          false,
          "Only people with the link can find it now.",
        ] as const)
      : admin
        ? ([
            now === "asked"
              ? "The person who made this match would like it on the Matches page."
              : "Only people with the link can find this match.",
            "Put it on the Matches page",
            true,
            "It's on the Matches page now.",
          ] as const)
        : now === "asked"
          ? ([
              "You asked for a place on our Matches page. An admin has a look first.",
              "Never mind",
              false,
              "Only people with the link can find it.",
            ] as const)
          : ([
              "Only people with the link can find this match. It can be on our Matches page too.",
              "Ask for a place",
              true,
              "We've asked. An admin has a look first.",
            ] as const);
  return (
    <div className="listing">
      <p>{text}</p>
      <button type="button" className="btn quiet small" disabled={busy} onClick={() => onSet(listed, said)}>
        {button}
      </button>
    </div>
  );
}

/** Everything a scorer needs a few times in a match, kept off the pad. */
export function Options({
  desk,
  store,
  press,
  can,
  scorers,
  listing,
  sharing,
  setSharing,
}: {
  desk: Desk;
  store: DeskStore;
  press(p: Press): Promise<boolean>;
  can: { score: boolean; manage: boolean };
  scorers: Scorer[];
  listing: DeskReply["listing"];
  sharing: boolean;
  setSharing(on: boolean): void;
}) {
  const admin = useSession()?.user.role !== "fan";
  const [open, setOpen] = useState<Open>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const manual = desk.mode === "manual";
  const live = manual && desk.phase === "live";
  const going = live || (manual && desk.phase === "innings_over");
  const url = `${location.origin}/match/${desk.id}`;
  const title = desk.title;
  const show = sharing ? "share" : open;
  const close = () => {
    setOpen(null);
    setSharing(false);
  };
  const get = (format: string) =>
    download(`/studio/matches/${desk.id}/export?format=${format}`, `${desk.id}.${format}`).catch((e: ApiError) =>
      toast(e.message, "bad"),
    );
  const once = async (run: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await run();
    } finally {
      setBusy(false);
    }
  };
  const act = (p: Press) =>
    void once(async () => {
      if (await press(p)) close();
    });
  const people = (run: () => Promise<DeskReply>, done: string) =>
    once(async () => {
      const no = await store.change(run);
      toast(no ?? done, no ? "bad" : "good");
      if (!no) setEmail("");
    });

  /** Changes the match itself rather than the score, then shows what the server made of it. */
  const change = (what: Record<string, unknown>, said: string) =>
    void once(async () => {
      const no = await store.change(async () => {
        await api("PATCH", `/studio/matches/${desk.id}`, what);
        return api<DeskReply>("GET", `/studio/matches/${desk.id}`);
      });
      toast(no ?? said, no ? "bad" : "good");
      if (!no) close();
    });

  function details(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const at = String(f.get("startsAt") ?? "");
    const overs = Number(f.get("overs"));
    change(
      {
        title: f.get("title"),
        venue: f.get("venue"),
        ...(desk.phase === "scheduled" && { startsAt: at ? new Date(at).toISOString() : null }),
        ...(overs && overs !== desk.overs && { overs }),
      },
      "Saved. Fans see it already.",
    );
  }

  function revise(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const target = String(f.get("target") ?? "");
    act({ kind: "revise", overs: Number(f.get("overs")), target: target ? Number(target) : null });
  }
  return (
    <>
      <Menu label="Match options" className="icon-btn" button={<Icon name="more" />}>
        <button type="button" onClick={() => setOpen("share")}>
          <Icon name="share" />
          Share the match
        </button>
        {can.manage && manual && (
          <button type="button" onClick={() => setOpen("details")}>
            <Icon name="pencil" />
            Edit details
          </button>
        )}
        {can.manage && manual && (
          <button type="button" onClick={() => setOpen("scorers")}>
            <Icon name="users" />
            Scorers
          </button>
        )}
        {can.score && going && (
          <button type="button" onClick={() => setOpen("revise")}>
            <Icon name="clock" />
            Rain: change overs or target
          </button>
        )}
        {can.manage && manual && desk.phase !== "finished" && (
          <button type="button" onClick={() => setOpen("limit")}>
            <Icon name="card" />
            Overs for each bowler
          </button>
        )}
        {can.score && live && (
          <button type="button" onClick={() => setOpen("close")}>
            <Icon name="check" />
            End this innings
          </button>
        )}
        {can.score && desk.canReopen && (
          <button type="button" onClick={() => act({ kind: "reopen" })}>
            <Icon name="undo" />
            Reopen the innings
          </button>
        )}
        <button type="button" onClick={() => void get("csv")}>
          <Icon name="download" />
          Download as a spreadsheet
        </button>
        <button type="button" onClick={() => void get("json")}>
          <Icon name="download" />
          Download as JSON
        </button>
        {can.score && manual && desk.phase !== "finished" && (
          <button type="button" onClick={() => setOpen("abandon")}>
            <Icon name="warn" />
            Abandon the match
          </button>
        )}
        {can.manage && manual && desk.phase !== "live" && !desk.archived && (
          <button type="button" onClick={() => setOpen("archive")}>
            <Icon name="archive" />
            Archive
          </button>
        )}
      </Menu>

      {show === "share" && (
        <Sheet title="Share the match" onClose={close}>
          <p className="muted">Anyone with this link can follow every ball. They don't need an account.</p>
          <Qr text={url} />
          <p className="copy-line">
            <code>{url}</code>
          </p>
          <div className="tiles three">
            <button type="button" className="btn quiet" onClick={() => void copy(url, "Link copied.")}>
              <Icon name="copy" />
              Copy
            </button>
            <a
              className="btn quiet"
              href={whatsApp(`Follow ${title} live, ball by ball.`, url)}
              target="_blank"
              rel="noreferrer"
            >
              WhatsApp
            </a>
            <button type="button" className="btn quiet" onClick={() => void share(title, url)}>
              <Icon name="share" />
              More
            </button>
          </div>
          {manual && !desk.practice && (admin || can.manage) && (
            <Listing
              now={listing}
              admin={admin}
              busy={busy}
              onSet={(listed, said) =>
                void people(() => api("POST", `/studio/matches/${desk.id}/listing`, { listed }), said)
              }
            />
          )}
          <details className="fold">
            <summary>Put the score on a video stream</summary>
            <p className="hint">
              Add this address to OBS as a browser source, 1920 by 1080. The background is see-through.
            </p>
            <p className="copy-line">
              <code>{`${location.origin}/overlay/${desk.id}`}</code>
            </p>
            <button
              type="button"
              className="btn quiet small"
              onClick={() => void copy(`${location.origin}/overlay/${desk.id}`)}
            >
              <Icon name="copy" />
              Copy the overlay address
            </button>
          </details>
        </Sheet>
      )}

      {show === "scorers" && (
        <Sheet title="Scorers" onClose={close}>
          <p className="muted">
            A scorer can score this match from their own phone. They can't open anything else in Studio.
          </p>
          {scorers.length ? (
            <ul className="rows">
              {scorers.map((s) => (
                <li key={s.id}>
                  <span>{s.name}</span>
                  <button
                    type="button"
                    className="btn plain small"
                    disabled={busy}
                    onClick={() =>
                      void people(
                        () => api("DELETE", `/studio/matches/${desk.id}/scorers/${s.id}`),
                        `${s.name} can no longer score this match.`,
                      )
                    }
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Only you can score this match so far.</p>
          )}
          <form
            className="with-go"
            onSubmit={(e) => {
              e.preventDefault();
              void people(
                () => api("POST", `/studio/matches/${desk.id}/scorers`, { email }),
                "They can score this match now.",
              );
            }}
          >
            <label className="field">
              Their email
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="The one they signed up with"
              />
            </label>
            <button className="btn primary" disabled={busy}>
              Add scorer
            </button>
          </form>
        </Sheet>
      )}

      {show === "details" && (
        <Sheet title="Match details" onClose={close}>
          <form className="stack" onSubmit={details}>
            <label className="field">
              Title
              <input name="title" required maxLength={60} defaultValue={title} />
            </label>
            <label className="field">
              Ground
              <input name="venue" maxLength={80} placeholder="Optional" defaultValue={desk.venue} />
            </label>
            {desk.phase === "scheduled" && (
              <div className="two-fields">
                <label className="field">
                  Starts
                  <input
                    name="startsAt"
                    type="datetime-local"
                    defaultValue={desk.startsAt ? onThisClock(desk.startsAt) : ""}
                  />
                </label>
                <label className="field">
                  Overs a side
                  <input name="overs" type="number" min={1} max={50} required defaultValue={desk.overs} />
                </label>
              </div>
            )}
            <button className="btn primary big" disabled={busy}>
              Save
            </button>
          </form>
        </Sheet>
      )}

      {show === "revise" && (
        <Sheet title="Change overs or target" onClose={close}>
          <form className="stack" onSubmit={revise}>
            <p className="muted">
              For rain or a late start.{" "}
              {desk.innings === 2
                ? "Enter the target your league's rule gives you, or leave it as it is."
                : "The chase will use the same number of overs."}
            </p>
            <label className="field">
              Overs a side
              <input name="overs" type="number" min={1} max={50} required defaultValue={desk.overs} />
              <small>
                Each bowler may still bowl {desk.bowlerLimit}. If your rules lower that too, change it under Overs for
                each bowler.
              </small>
            </label>
            {desk.innings === 2 && (
              <label className="field">
                Target
                <input name="target" type="number" min={1} max={1000} defaultValue={desk.score.target ?? ""} />
                <small>What they need to win, not to tie.</small>
              </label>
            )}
            <button className="btn primary big" disabled={busy}>
              Save the change
            </button>
          </form>
        </Sheet>
      )}

      {show === "limit" && (
        <Sheet title="Overs for each bowler" onClose={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(new FormData(e.currentTarget).get("n"));
              change({ bowlerLimit: n }, `Each bowler may bowl ${n}.`);
            }}
          >
            <label className="field">
              Most overs one bowler may bowl
              <input name="n" type="number" min={1} max={50} required defaultValue={desk.bowlerLimit} />
              <small>Usually a fifth of the innings: 4 in a 20-over match.</small>
            </label>
            <button className="btn primary big" disabled={busy}>
              Save
            </button>
          </form>
        </Sheet>
      )}

      {show === "close" && (
        <Sheet title="End this innings?" onClose={close}>
          <p>
            Use this when a side declares or can't carry on.{" "}
            {desk.innings === 1
              ? `The other side will need ${desk.score.runs + 1} to win.`
              : "The match ends and the result is worked out from the score."}{" "}
            You can reopen it straight afterwards.
          </p>
          <div className="sheet-foot">
            <button type="button" className="btn quiet" onClick={close}>
              Carry on
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => act({ kind: "close" })}>
              End the innings
            </button>
          </div>
        </Sheet>
      )}
      {show === "abandon" && (
        <Sheet title="Abandon the match?" onClose={close}>
          <p>
            The match ends with no result. Every ball already scored is kept. You can reopen it straight afterwards.
          </p>
          <div className="sheet-foot">
            <button type="button" className="btn quiet" onClick={close}>
              Carry on
            </button>
            <button type="button" className="btn danger" disabled={busy} onClick={() => act({ kind: "abandon" })}>
              Abandon the match
            </button>
          </div>
        </Sheet>
      )}
      {show === "archive" && (
        <Sheet title="Archive this match?" onClose={close}>
          <p>
            It disappears from every list and its link stops working. Nothing is deleted. Under Matches, in Archived,
            you can restore it or delete it for good.
          </p>
          <div className="sheet-foot">
            <button type="button" className="btn quiet" onClick={close}>
              Keep it
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={busy}
              onClick={() =>
                void once(async () => {
                  try {
                    await api("PATCH", `/studio/matches/${desk.id}`, { archived: true });
                    toast(`${title} is archived.`, "good");
                    await go("/studio/matches");
                  } catch (e) {
                    toast((e as ApiError).message, "bad");
                  }
                })
              }
            >
              Archive it
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
