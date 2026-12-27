import { useDeferredValue, useState } from "react";
import type { Person } from "../../../shared/studio.ts";
import type { Role } from "../../../shared/types.ts";
import { api, type ApiError } from "../../lib/api.ts";
import { toast, useLoad, useSession } from "../../lib/hooks.ts";
import { copy } from "../../lib/share.ts";
import { Bones, dateText, plural, timeText } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { PageHead, Trouble } from "./Overview.tsx";

const ROLES: [Role, string, string][] = [
  ["fan", "Fan", "Predicts and chats. Runs their own matches, and scores the ones they're added to."],
  ["admin", "Admin", "Also looks after chat, and decides which matches are on the public Matches page."],
  ["owner", "Owner", "Everything, including roles and email addresses."],
];

const muted = (p: Person) => !!p.mutedUntil && new Date(p.mutedUntil) > new Date();

export default function People() {
  const me = useSession()!.user;
  const owner = me.role === "owner";
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Person | null>(null);
  const [link, setLink] = useState("");
  const term = useDeferredValue(search);
  const { data, error, reload } = useLoad<{ total: number; people: Person[] }>(
    `/studio/people?search=${encodeURIComponent(term)}&page=${page}`,
  );
  const act = async (run: () => Promise<unknown>, said: string) => {
    try {
      await run();
      toast(said, "good");
      setOpen(null);
      void reload();
    } catch (e) {
      toast((e as ApiError).message, "bad");
    }
  };
  return (
    <>
      <PageHead title="People" about={data ? plural(data.total, "account") : undefined}>
        <label className="search">
          <Icon name="search" />
          <span className="sr">Search people</span>
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder={owner ? "Name or email" : "Name"}
          />
        </label>
      </PageHead>
      {error && !data ? (
        <Trouble message={error.message} again={reload} />
      ) : !data ? (
        <Bones n={8} />
      ) : !data.people.length ? (
        <p className="empty">Nobody matches "{term}".</p>
      ) : (
        <ul className="people">
          {data.people.map((p) => (
            <li key={p.id}>
              <span className="face" aria-hidden="true">
                {p.name.trim()[0]?.toUpperCase()}
              </span>
              <div className="who">
                <strong>{p.name}</strong>
                <small>{p.email}</small>
              </div>
              <span className="row">
                {p.role !== "fan" && <span className="badge kit">{p.role === "owner" ? "Owner" : "Admin"}</span>}
                {p.shared && <span className="badge">Test login</span>}
                {muted(p) && <span className="badge bad">Muted until {timeText(p.mutedUntil!)}</span>}
              </span>
              <span className="hint num">
                {plural(p.predictions, "prediction")}, {plural(p.messages, "message")}
              </span>
              <span className="hint">Joined {dateText(p.joined)}</span>
              <button
                type="button"
                className="btn quiet small"
                disabled={p.id === me.id}
                onClick={() => {
                  setLink("");
                  setOpen(p);
                }}
              >
                {p.id === me.id ? "You" : "Manage"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {data && data.total > 30 && (
        <div className="row pages">
          <button type="button" className="btn quiet small" disabled={!page} onClick={() => setPage(page - 1)}>
            Newer
          </button>
          <span className="hint num">
            {page * 30 + 1} to {Math.min(data.total, page * 30 + 30)} of {data.total}
          </span>
          <button
            type="button"
            className="btn quiet small"
            disabled={(page + 1) * 30 >= data.total}
            onClick={() => setPage(page + 1)}
          >
            Older
          </button>
        </div>
      )}
      {open && (
        <Sheet title={open.name} onClose={() => setOpen(null)}>
          <p className="muted">{open.email}</p>
          <fieldset className="choose">
            <legend>Chat</legend>
            {muted(open) ? (
              <button
                type="button"
                className="btn quiet"
                onClick={() =>
                  void act(
                    () => api("POST", `/studio/people/${open.id}/mute`, { minutes: 0 }),
                    `${open.name} can chat again.`,
                  )
                }
              >
                Unmute
              </button>
            ) : (
              <div className="chips">
                {(
                  [
                    [10, "10 minutes"],
                    [60, "1 hour"],
                    ...(owner
                      ? [
                          [1440, "1 day"],
                          [10080, "1 week"],
                        ]
                      : []),
                  ] as [number, string][]
                ).map(([n, w]) => (
                  <button
                    key={n}
                    type="button"
                    className="chip"
                    disabled={open.role !== "fan" || (open.shared && !owner)}
                    onClick={() =>
                      void act(
                        () => api("POST", `/studio/people/${open.id}/mute`, { minutes: n }),
                        `${open.name} is muted for ${w}.`,
                      )
                    }
                  >
                    Mute for {w}
                  </button>
                ))}
              </div>
            )}
            {open.role !== "fan" && <p className="hint">Admins and owners can't be muted.</p>}
          </fieldset>
          <fieldset className="choose" disabled={!owner}>
            <legend>Role</legend>
            <div className="tiles">
              {ROLES.map(([r, name, about]) => (
                <button
                  key={r}
                  type="button"
                  className="tile left"
                  aria-pressed={open.role === r}
                  disabled={!owner || (open.shared && r === "owner")}
                  onClick={() =>
                    open.role !== r &&
                    void act(
                      () => api("POST", `/studio/people/${open.id}/role`, { role: r }),
                      `${open.name} is now ${r === "fan" ? "a fan" : r === "admin" ? "an admin" : "an owner"}.`,
                    )
                  }
                >
                  <strong>{name}</strong>
                  <small>{about}</small>
                </button>
              ))}
            </div>
            {!owner && <p className="hint">Only the owner can change roles.</p>}
          </fieldset>
          {owner && !open.shared && (
            <fieldset className="choose">
              <legend>Forgotten password</legend>
              {link ? (
                <>
                  <p className="hint">Send this to {open.name} yourself. It works once, for an hour.</p>
                  <p className="copy-line">
                    <code>{link}</code>
                  </p>
                  <button type="button" className="btn quiet" onClick={() => void copy(link, "Link copied.")}>
                    <Icon name="copy" />
                    Copy the link
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn quiet"
                  onClick={async () => {
                    try {
                      setLink(
                        location.origin +
                          (await api<{ path: string }>("POST", `/studio/people/${open.id}/reset-link`)).path,
                      );
                    } catch (e) {
                      toast((e as ApiError).message, "bad");
                    }
                  }}
                >
                  <Icon name="key" />
                  Make a reset link
                </button>
              )}
            </fieldset>
          )}
        </Sheet>
      )}
    </>
  );
}
