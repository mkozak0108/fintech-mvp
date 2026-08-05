"use client";

import { useActionState } from "react";
import { formatCents } from "@/lib/money";
import type { ActiveHold, CardWithSpend } from "@/lib/queries";
import styles from "./debug.module.scss";
import {
  fireAuthorization,
  fireClearing,
  fireFunding,
  replayLastWebhook,
  runExpirySweep,
  type Exchange,
} from "./actions";

function ExchangeView({ x }: { x: Exchange | null }) {
  if (!x) return null;
  if (x.error) {
    return (
      <div className={styles.exchange}>
        <div className="statusline err">{x.error}</div>
      </div>
    );
  }
  return (
    <div className={styles.exchange}>
      {x.request ? (
        <div>
          <div className={styles.xlabel}>
            Request · {x.request.method} {x.request.url}
          </div>
          <pre className="code">{x.request.body}</pre>
          {x.request.signature ? (
            <pre className="code" style={{ marginTop: 6 }}>
              x-signature: {x.request.signature}
            </pre>
          ) : null}
        </div>
      ) : null}
      <div>
        <div className={styles.xlabel}>
          Response{" "}
          <span className={`statusline ${x.response.status < 400 ? "ok" : "err"}`}>
            {x.response.status > 0 ? `HTTP ${x.response.status}` : ""}
          </span>
        </div>
        <pre className="code">{x.response.body}</pre>
      </div>
    </div>
  );
}

export function AuthorizationPanel({ cards }: { cards: CardWithSpend[] }) {
  const [state, action, pending] = useActionState(fireAuthorization, null);
  return (
    <div className={styles.card}>
      <h3>Authorization webhook</h3>
      <p className={styles.hint}>Signed server-side and POSTed to /api/webhooks/authorization.</p>
      <form action={action}>
        <div className={styles.frow}>
          <div>
            <label className="f" htmlFor="auth-card">
              Card
            </label>
            <select id="auth-card" name="card_id" defaultValue={cards[0]?.id}>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.cardholder} ··{c.last4}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="f" htmlFor="auth-amount">
              Amount (EUR)
            </label>
            <input id="auth-amount" type="text" name="amount" placeholder="129.90" />
          </div>
        </div>
        <div className={styles.frow}>
          <div>
            <label className="f" htmlFor="auth-merchant">
              Merchant
            </label>
            <input id="auth-merchant" type="text" name="merchant" placeholder="Hetzner Online" />
          </div>
        </div>
        <button disabled={pending}>{pending ? "Sending…" : "Send authorization"}</button>
      </form>
      <ExchangeView x={state} />
    </div>
  );
}

export function ClearingPanel({ holds }: { holds: ActiveHold[] }) {
  const [state, action, pending] = useActionState(fireClearing, null);
  return (
    <div className={styles.card}>
      <h3>Clearing webhook</h3>
      <p className={styles.hint}>
        Captured amount is editable - clear more or less than the hold to see both paths.
      </p>
      <form action={action}>
        <div className={styles.frow}>
          <div>
            <label className="f" htmlFor="clr-hold">
              Active hold
            </label>
            <select id="clr-hold" name="authorization_id" defaultValue={holds[0]?.authorizationId}>
              {holds.length === 0 ? <option value="">no active holds</option> : null}
              {holds.map((h) => (
                <option key={h.id} value={h.authorizationId}>
                  {h.merchant} · {formatCents(h.amountCents)} · {h.cardholder}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="f" htmlFor="clr-amount">
              Captured (EUR)
            </label>
            <input
              id="clr-amount"
              type="text"
              name="captured"
              placeholder="editable, e.g. 135.20"
            />
          </div>
        </div>
        <button disabled={pending || holds.length === 0}>
          {pending ? "Sending…" : "Send clearing"}
        </button>
      </form>
      <ExchangeView x={state} />
    </div>
  );
}

export function ReplayPanel() {
  const [state, action, pending] = useActionState(replayLastWebhook, null);
  return (
    <div className={styles.card}>
      <h3>Replay last webhook</h3>
      <p className={styles.hint}>
        Re-sends the exact bytes and signature of the last webhook - the response must come back
        identical. This is what processor retries look like.
      </p>
      <form action={action}>
        <button className="ghost" disabled={pending}>
          {pending ? "Replaying…" : "Replay verbatim"}
        </button>
      </form>
      <ExchangeView x={state} />
    </div>
  );
}

export function SweepPanel() {
  const [state, action, pending] = useActionState(runExpirySweep, null);
  return (
    <div className={styles.card}>
      <h3>Expiry sweep</h3>
      <p className={styles.hint}>
        Releases holds older than 7 days. Racing this against a clearing is settled by the
        one_release_per_hold index, not by luck.
      </p>
      <form action={action}>
        <button className="ghost" disabled={pending}>
          {pending ? "Sweeping…" : "Run sweep"}
        </button>
      </form>
      <ExchangeView x={state} />
    </div>
  );
}

export function FundingPanel() {
  const [state, action, pending] = useActionState(fireFunding, null);
  return (
    <div className={styles.card}>
      <h3>Fund account</h3>
      <p className={styles.hint}>Posts a funding pair directly - not a processor webhook.</p>
      <form action={action}>
        <div className={styles.frow}>
          <div>
            <label className="f" htmlFor="fund-amount">
              Amount (EUR)
            </label>
            <input id="fund-amount" type="text" name="amount" placeholder="5000.00" />
          </div>
        </div>
        <button disabled={pending}>{pending ? "Funding…" : "Add funds"}</button>
      </form>
      <ExchangeView x={state} />
    </div>
  );
}
