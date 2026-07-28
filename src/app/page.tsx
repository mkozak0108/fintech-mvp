import { formatCents } from "@/lib/money";
import { getAccount, getActiveHolds, getBalances, getCardsWithSpend } from "@/lib/queries";

export const dynamic = "force-dynamic";

function LimitBar({ label, spend, limit }: { label: string; spend: number; limit: number }) {
  const pct = Math.min(100, (spend / limit) * 100);
  return (
    <div className="limitrow">
      <div className="lr-top">
        <span>{label}</span>
        <span>
          <b>{formatCents(spend)}</b> / {formatCents(limit)}
        </span>
      </div>
      <div className="bar">
        <i className={pct > 80 ? "hot" : undefined} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default async function Dashboard() {
  const account = await getAccount();
  if (!account) {
    return <p className="empty">No account found. Run the seed: npm run seed</p>;
  }
  const [bal, cards, activeHolds] = await Promise.all([
    getBalances(account.id),
    getCardsWithSpend(account.id),
    getActiveHolds(account.id),
  ]);

  return (
    <main>
      <h1>{account.name}</h1>
      <p className="sub">
        Balances are never stored - every figure on this page is a sum over the append-only ledger.
      </p>

      <div className="balances">
        <div className="stat">
          <div className="label">Available</div>
          <div className="value">{formatCents(bal.availableCents)}</div>
          <div className="note">what new authorizations can spend</div>
        </div>
        <div className="stat">
          <div className="label">Current</div>
          <div className="value dim">{formatCents(bal.currentCents)}</div>
          <div className="note">settled money: funding minus captures</div>
        </div>
        <div className="stat">
          <div className="label">On hold</div>
          <div className="value dim">{formatCents(bal.heldCents)}</div>
          <div className="note">
            {activeHolds.length} active authorization{activeHolds.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>
      <p className="explain">
        Available = current − held: {formatCents(bal.heldCents)} is reserved by merchants but not yet
        captured, so only {formatCents(bal.availableCents)} can back new authorizations.
      </p>

      <h2>Cards</h2>
      <div className="cardgrid">
        {cards.map((c) => (
          <div className="cardtile" key={c.id}>
            <div className="holder">{c.cardholder}</div>
            <div className="pan">···· {c.last4}</div>
            <LimitBar label="Today" spend={c.daySpendCents} limit={c.dailyLimitCents} />
            <LimitBar label="This month" spend={c.monthSpendCents} limit={c.monthlyLimitCents} />
            <div className="pertx">
              per transaction up to <b>{formatCents(c.perTxLimitCents)}</b>
            </div>
          </div>
        ))}
      </div>

      <h2>Active holds</h2>
      <div className="panel">
        {activeHolds.length === 0 ? (
          <div className="empty">No active holds.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Merchant</th>
                <th>Card</th>
                <th>Placed</th>
                <th>Expires</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {activeHolds.map((h) => (
                <tr key={h.id}>
                  <td>{h.merchant}</td>
                  <td className="dimtext">
                    {h.cardholder} ··{h.last4}
                  </td>
                  <td className="dimtext">{h.placedAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</td>
                  <td className="dimtext">{h.expiresAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</td>
                  <td className="num">{formatCents(h.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}
