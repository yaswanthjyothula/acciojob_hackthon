import { useEffect, useEffectEvent, useState } from "react";
import "../../styles/utility.css";
import type { User } from "../../../shared/types.ts";
import { api, setSession, type Session } from "../../lib/api.ts";
import { toast, useSession } from "../../lib/hooks.ts";
import { go } from "../../lib/nav.tsx";
import { AuthForm, logOut, type AuthMode } from "../../ui/Auth.tsx";
import { Bones, Link } from "../../ui/bits.tsx";
import { DemoLogins } from "../../ui/DemoLogins.tsx";
import { Icon } from "../../ui/icons.tsx";
import { CardLayout } from "../layout/CardLayout.tsx";

/** Where to go after logging in. Only pages of this site, so a link can't log people in and send them somewhere else. */
const onSite = (to: string | null) => (to && /^\/(?![/\\])/.test(to) ? to : "");
const home = (user: User) => (user.studio || user.role !== "fan" ? "/studio" : "/match/demo");

/** After Google or GitHub, the server sends people back here with a login, or what went wrong, after the # in the address. */
function arrived() {
  const from = new URLSearchParams(location.hash.slice(1));
  return {
    token: from.get("token"),
    problem: from.get("problem") ?? "",
    next: onSite(from.get("next") ?? new URLSearchParams(location.search).get("next")),
  };
}

const FirstSteps = ({ name }: { name: string }) => (
  <CardLayout
    title={`You're in, ${name.split(" ")[0]}`}
    about="What would you like to do first? You can do the other one later."
  >
    <div className="first-steps">
      <Link href="/match/demo">
        <Icon name="live" />
        <strong>Follow a match</strong>
        <span>Call the next over, chat with other fans and ask anything about the score.</span>
      </Link>
      <Link href="/studio">
        <Icon name="card" />
        <strong>Score a match</strong>
        <span>Add your two teams and send everyone one link. Or try the desk on a practice match first.</span>
      </Link>
    </div>
  </CardLayout>
);

/** /signup and /login. Your own account on the left, the two demo logins on the right. */
export default function SignIn({ mode }: { mode: AuthMode }) {
  const session = useSession();
  const [{ token, problem, next }] = useState(arrived);
  const [failed, setFailed] = useState(problem);
  const [step, setStep] = useState<"form" | "first" | "leaving">(token ? "leaving" : "form");

  const leave = (user: User) => {
    setStep("leaving");
    void go(next || home(user), { replace: true });
  };
  const enter = useEffectEvent(async (given: string) => {
    try {
      const { user } = await api<{ user: User }>("GET", "/me", undefined, { token: given });
      setSession({ token: given, user });
      toast(`Welcome, ${user.name}.`, "good");
      leave(user);
    } catch {
      setStep("form");
      setFailed("That login didn't go through. Try again, or use your email.");
    }
  });
  useEffect(() => {
    if (location.hash) history.replaceState(null, "", location.pathname + location.search); // a login must not stay in the address bar
    if (token) void enter(token);
  }, [token]);
  const done = ({ user }: Session) => {
    if (mode !== "signup" || next) return leave(user);
    setStep("first");
    scrollTo({ top: 0 });
  };

  if (step === "leaving")
    return (
      <CardLayout title="Logging you in">
        <Bones n={4} />
      </CardLayout>
    );
  if (step === "first" && session) return <FirstSteps name={session.user.name} />;
  if (session)
    return (
      <CardLayout
        title="You're logged in"
        about={`As ${session.user.name}, ${session.user.email}.`}
        beside={<DemoLogins />}
      >
        <Link className="btn primary big block" href={next || home(session.user)}>
          Carry on
        </Link>
        <Link className="btn quiet big block" href="/me">
          Your account
        </Link>
        <p className="auth-swap">
          Not you?{" "}
          <button type="button" className="link" onClick={logOut}>
            Log out
          </button>
        </p>
      </CardLayout>
    );
  return (
    <CardLayout
      title={mode === "signup" ? "Create your account" : "Log in"}
      about={
        mode === "signup"
          ? "Free. Call overs, chat, and score your own matches."
          : "Your points, your calls and your matches are where you left them."
      }
      beside={<DemoLogins />}
      below={
        <p>
          Only here to watch?{" "}
          <Link className="link" href="/match/demo">
            Open the live match
          </Link>
          . You don't need an account for that.
        </p>
      }
    >
      <a className="btn kit block demo-jump" href="#demo-logins">
        Just looking? Use a demo login
      </a>
      {failed && (
        <p className="error" role="alert">
          {failed}
        </p>
      )}
      <AuthForm
        mode={mode}
        next={next || "/match/demo"}
        onDone={done}
        onMode={(m) => void go(`/${m}${location.search}`)}
      />
    </CardLayout>
  );
}
