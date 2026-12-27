import { Link } from "../../ui/bits.tsx";
import { ENDPOINTS } from "../content/endpoints.ts";
import { FEED_SAMPLE, HOOK_SAMPLE, SCORE_SAMPLE, SIGNATURE_SAMPLE, withSite } from "../content/samples.ts";
import { DocsLayout, type DocGroup } from "../layout/DocsLayout.tsx";
import { CodeBlock } from "../parts/CodeBlock.tsx";
import { EndpointCard } from "../parts/EndpointCard.tsx";
import { Table } from "../parts/Table.tsx";

const code = (t: string) => <code>{t}</code>;

const guides = (): DocGroup[] => [
  {
    title: "Start here",
    sections: [
      {
        id: "quickstart",
        title: "Quickstart",
        words: "curl health first call start wscat begin",
        parts: [
          { id: "one-call", title: "Make one call" },
          { id: "open-the-feed", title: "Open the live feed" },
          { id: "keep-your-place", title: "Keep your place" },
        ],
        body: (
          <>
            <p>
              There is a match running at all times. Its id is <code>demo</code>, a ball is bowled every 2.5 seconds,
              and reading it needs no account. Everything below works if you paste it now.
            </p>
            <h3 id="one-call">Make one call</h3>
            <CodeBlock label="the first call" code={withSite(`curl "{site}/api/matches"`)} />
            <p>
              You get every public match with its score. The demo comes first. Its <code>seq</code> is the number of its
              latest ball.
            </p>
            <h3 id="open-the-feed">Open the live feed</h3>
            <CodeBlock label="the feed command" code={withSite(`npx wscat -c "{ws}/ws?matchId=demo&since=0"`)} />
            <p>
              Balls arrive as they are bowled, one JSON message each. With <code>since=0</code> you first get the match
              so far.
            </p>
            <h3 id="keep-your-place">Keep your place</h3>
            <p>
              This is a complete client. Stop your network for a while and start it again: the balls you missed come
              first, in order, and then the live ones.
            </p>
            <CodeBlock label="the feed client" code={withSite(FEED_SAMPLE)} />
          </>
        ),
      },
      {
        id: "authentication",
        title: "Authentication",
        words: "login signup token bearer jwt password roles permissions two-step",
        parts: [
          { id: "get-a-token", title: "Get a token" },
          { id: "roles", title: "Roles" },
        ],
        body: (
          <>
            <p>
              Reading a match needs nothing. Calling an over, chatting and scoring need to know who you are. Send a
              token or an <a href="#api-keys">API key</a> in the <code>Authorization</code> header.
            </p>
            <h3 id="get-a-token">Get a token</h3>
            <CodeBlock
              label="the login command"
              code={withSite(`curl -X POST "{site}/api/auth/login" \\
  -H "content-type: application/json" \\
  -d '{"email":"asha@example.com","password":"..."}'

# {"token":"eyJhbGciOi...","user":{"id":"...","name":"Asha","role":"fan"}}

curl "{site}/api/me" -H "Authorization: Bearer eyJhbGciOi..."`)}
            />
            <ul>
              <li>A token works for 7 days. Changing the password ends every token made before it.</li>
              <li>
                If the account uses two-step login, the first try answers 401 with <code>"code": "two_factor"</code>.
                Send the same body again with <code>"code": "123456"</code>.
              </li>
              <li>Ten wrong passwords in ten minutes pause that email for that network.</li>
            </ul>
            <h3 id="roles">Roles</h3>
            <Table
              head={["Role", "May do"]}
              rows={[
                ["Fan", "Watch, call overs, chat, ask. Create teams and matches, and score them"],
                ["Scorer", "A fan who was added to somebody else's match. They can score that one too"],
                ["Admin", "Also decide what the Matches page lists, moderate chat, see the audience"],
                ["Owner", "Everything, including giving people roles"],
              ]}
            />
            <p>
              The role is read from the database on every request. It isn't taken from the token, so taking a role away
              works at once.
            </p>
          </>
        ),
      },
      {
        id: "api-keys",
        title: "API keys",
        words: "key kb_ revoke program server secret",
        parts: [],
        body: (
          <>
            <p>
              A key is for a program, so you don't have to put your password in it. Make one in Studio under{" "}
              <Link href="/studio/connections">Connections</Link>. It starts with <code>kb_</code> and is shown once.
            </p>
            <CodeBlock
              label="the key example"
              code={withSite(`curl "{site}/api/studio/matches" -H "Authorization: Bearer kb_..."`)}
            />
            <ul>
              <li>A key can do what its owner can do, apart from making more keys or connections.</li>
              <li>
                We store only a SHA-256 hash of it, so nobody can read it back, including us. If you lose it, make a new
                one.
              </li>
              <li>
                Give each program its own key. You can have ten, see when each was last used, and revoke one without
                breaking the rest.
              </li>
              <li>Keep keys on a server. Anyone who can read your web page's code can read a key inside it.</li>
            </ul>
          </>
        ),
      },
    ],
  },
  {
    title: "Guides",
    sections: [
      {
        id: "live-feed",
        title: "The live feed",
        words: "websocket ws since seq replay reconnect messages ball undo ping order",
        parts: [
          { id: "the-promise", title: "What you can rely on" },
          { id: "messages", title: "Messages" },
          { id: "the-ball", title: "Inside a ball" },
        ],
        body: (
          <>
            <CodeBlock label="the feed address" code={withSite(`{ws}/ws?matchId=<id>&since=<seq>`)} />
            <h3 id="the-promise">What you can rely on</h3>
            <ul>
              <li>
                Every ball in a match has a <code>seq</code>. It goes up by one each time, with no gaps.
              </li>
              <li>
                Connect with the last <code>seq</code> you saw and you get everything after it, in order, and only then
                the next live ball. Nothing is missing and nothing comes twice.
              </li>
              <li>
                A correction is a message of its own, with its own <code>seq</code>, so a client that was offline hears
                about it too.
              </li>
              <li>
                Leave <code>since</code> out to skip the past and go straight to live. A number more than 3,000 balls
                old starts you at the first ball of the current match.
              </li>
              <li>
                The server closes a connection after about five minutes. Reconnect as in the{" "}
                <a href="#keep-your-place">example</a> and you lose nothing.
              </li>
            </ul>
            <h3 id="messages">Messages</h3>
            <Table
              head={["type", "What happened", "Carries"]}
              rows={[
                [
                  code("hello"),
                  "You're connected",
                  <>
                    {code("seq")}, and {code("replaying")}: how many balls are coming before the live ones
                  </>,
                ],
                [code("ball"), "A ball was bowled", "The whole ball, described below"],
                [
                  code("undo"),
                  "The scorer took a ball back",
                  <>{code("undoes")}: the seq of the ball that no longer counts, and the score without it</>,
                ],
                [code("live"), "You're up to date", code("seq")],
                [code("commentary"), "A better line for balls you already have", <>{code("items")}: seq and text</>],
                [code("edit"), "A ball got more detail, such as where it went", code("ball")],
                [
                  code("over"),
                  "An over ended and its predictions were settled",
                  <>
                    {code("innings")}, {code("over")}, {code("runs")}, {code("bucket")}
                  </>,
                ],
                [code("innings"), "An innings ended", <>{code("result")}, when that finished the match</>],
                [
                  code("match"),
                  "Something else changed: the toss, a new bowler, rain",
                  "Nothing. Fetch the match again",
                ],
                [code("chat"), "Somebody wrote", code("message")],
                [code("presence"), "How many are watching", code("fans")],
              ]}
            />
            <p>
              Ignore types you don't know, because we may add more. Send <code>{`{"type":"ping"}`}</code> whenever you
              want to check the connection, and you get a <code>pong</code>.
            </p>
            <h3 id="the-ball">Inside a ball</h3>
            <Table
              head={["Field", "Meaning"]}
              rows={[
                [code("seq"), "Its number in the match"],
                [
                  <>
                    {code("innings")}, {code("over")}, {code("ball")}, {code("overText")}
                  </>,
                  <>Where it came. Over 5, ball 3 has the text {code("4.3")}</>,
                ],
                [
                  <>
                    {code("batter")}, {code("nonStriker")}, {code("bowler")}
                  </>,
                  "Ids and names, with their figures after this ball",
                ],
                [
                  <>
                    {code("runs")}, {code("runsBat")}, {code("extras")}, {code("extraType")}
                  </>,
                  <>What it was worth. {code("extraType")} is wide, noball, bye, legbye or null</>,
                ],
                [
                  <>
                    {code("isWicket")}, {code("wicketKind")}, {code("out")}, {code("fielder")}
                  </>,
                  <>Who is out and how. In a run out, {code("out")} can be the non-striker</>,
                ],
                [code("score"), "The innings after this ball: runs, wickets, overs, run rate and target"],
                [
                  <>
                    {code("speed")}, {code("length")}, {code("shot")}
                  </>,
                  "How it was bowled and where it went, or null when nobody recorded it",
                ],
                [
                  <>
                    {code("overDone")}, {code("inningsDone")}
                  </>,
                  "Whether it finished the over or the innings",
                ],
                [
                  code("commentary"),
                  <>One line about it. {code("commentarySource")} says who wrote it: ai, auto or scorer</>,
                ],
              ]}
            />
          </>
        ),
      },
      {
        id: "webhooks",
        title: "Webhooks",
        words: "hook event signature hmac retry slack discord zapier post",
        parts: [
          { id: "what-arrives", title: "What arrives" },
          { id: "check-the-signature", title: "Check the signature" },
          { id: "retries", title: "Retries" },
        ],
        body: (
          <>
            <p>
              Let us call you. Add an https address in Studio under <Link href="/studio/connections">Connections</Link>,
              pick a match, and choose from <code>wicket</code>, <code>over</code>, <code>innings</code> and{" "}
              <code>result</code>. For Slack, Discord and Zapier there are{" "}
              <Link href="/integrations">ready-made versions</Link>.
            </p>
            <h3 id="what-arrives">What arrives</h3>
            <CodeBlock label="the example event" code={HOOK_SAMPLE} />
            <p>
              <code>text</code> is a sentence ready to post somewhere. <code>ball</code> is null for the end of an
              innings or a match.
            </p>
            <h3 id="check-the-signature">Check the signature</h3>
            <p>
              You're shown a secret once, starting with <code>whsec_</code>. The signature is an HMAC-SHA256 of the
              time, a dot and the raw body. Check it before you trust the message, and use the body exactly as it
              arrived.
            </p>
            <CodeBlock label="the signature check" code={SIGNATURE_SAMPLE} />
            <h3 id="retries">Retries</h3>
            <ul>
              <li>Answer with any 2xx status within five seconds. Do slow work afterwards.</li>
              <li>
                Anything else is tried again after 1, 5, 30, 120, 360 and 720 minutes, which is about 20 hours in all.
              </li>
              <li>
                The same event can reach you twice, for example when your answer got lost. Its <code>id</code> stays the
                same, so keep the ids you have handled.
              </li>
              <li>If the scorer takes the ball back before it was sent, it isn't sent.</li>
              <li>Studio lists each delivery with your server's answer, and has a button to send a test.</li>
            </ul>
          </>
        ),
      },
      {
        id: "score-from-code",
        title: "Score from your own program",
        words: "post score action practice uuid after bat extra wicket",
        parts: [],
        body: (
          <>
            <p>
              The desk in Studio has no private API. Your program can do what it does. This one starts a practice match
              and scores four balls:
            </p>
            <CodeBlock label="the scoring program" code={withSite(SCORE_SAMPLE)} />
            <Table
              head={["In a ball", "Meaning"]}
              rows={[
                [code("bat"), "Runs off the bat, 0 to 6"],
                [
                  <>
                    {code("extra")}, {code("extras")}
                  </>,
                  <>wide, noball, bye or legbye, and how many runs it gave. A plain wide is {code("1")}</>,
                ],
                [code("wicket"), "caught, bowled, lbw, run out, stumped or hit wicket"],
                [
                  <>
                    {code("out")}, {code("fielder")}, {code("nextBatter")}
                  </>,
                  <>For a run out, striker or non_striker. The other two take player ids</>,
                ],
                [code("bowler"), "Who bowls, when a new over starts"],
                [
                  <>
                    {code("angle")}, {code("distance")}, {code("speed")}, {code("length")}
                  </>,
                  "Optional. Angle 0 is straight back past the bowler, and it goes clockwise seen from above",
                ],
              ]}
            />
            <p>
              The rules are checked in the database, so an impossible ball is refused with a sentence that says why.
            </p>
          </>
        ),
      },
    ],
  },
];

const reference = (): DocGroup => ({
  title: "API reference",
  sections: ENDPOINTS.map((g) => ({
    id: g.id,
    title: g.title,
    words: g.list.map((e) => `${e.method} ${e.path} ${e.about}`).join(" "),
    parts: [],
    body: (
      <>
        <p>{g.about}</p>
        {g.list.map((e) => (
          <EndpointCard key={e.method + e.path} endpoint={e} />
        ))}
      </>
    ),
  })),
});

const rules = (): DocGroup => ({
  title: "Good to know",
  sections: [
    {
      id: "errors",
      title: "Errors",
      words: "status 400 401 403 404 409 422 429 500 error code",
      parts: [],
      body: (
        <>
          <p>
            Every error is JSON with a sentence you can show to a person. Some also carry a <code>code</code> for your
            program.
          </p>
          <CodeBlock
            label="an example error"
            code={`{ "error": "That over has already started, so its predictions are locked.", "code": "locked" }`}
          />
          <Table
            head={["Status", "Meaning"]}
            rows={[
              ["400", "The request is missing something or has the wrong shape"],
              ["401", "No token, or it has expired"],
              ["403", "You're logged in, but not allowed"],
              ["404", "There is no such thing"],
              ["409", "It clashes with something: a locked over, a second prediction, a ball scored by someone else"],
              ["413", "The request is over 64 KB"],
              ["422", "Moderation stopped the message"],
              ["429", <>Too many. Wait for the seconds in the {code("Retry-After")} header</>],
              ["500", "Our fault. Try again, and tell us if it keeps happening"],
            ]}
          />
        </>
      ),
    },
    {
      id: "limits",
      title: "Limits",
      words: "rate limit per minute how many",
      parts: [],
      body: (
        <>
          <p>Limits are counted in the database, so they hold whichever server answers you.</p>
          <Table
            head={["What", "How many"]}
            rows={[
              ["Chat messages", "5 in 10 seconds for each person"],
              ["Questions to the match", "12 a minute for each person"],
              ["New accounts", "200 in 10 minutes from one network"],
              ["Wrong passwords", "10 in 10 minutes for each email and network"],
              ["New matches", "20 an hour for each person"],
              ["Balls from simulate", "30 calls a minute, 12 balls a call"],
              ["API keys and connections", "10 of each for each person"],
            ]}
          />
          <p>
            The feed has no limit on reading. If you plan to open more than a few hundred connections,{" "}
            <Link href="/support">tell us first</Link>, so we can make sure there is room.
          </p>
        </>
      ),
    },
  ],
});

/** Everything a developer needs, on one page that can be searched. */
export default function Docs() {
  return (
    <DocsLayout
      groups={[...guides(), reference(), rules()]}
      intro={
        <>
          <h1>Documentation</h1>
          <p className="lede">
            Follow a match from your own code, get called when a wicket falls, or score one. Every example runs against
            a match that is always on.
          </p>
        </>
      }
    />
  );
}
