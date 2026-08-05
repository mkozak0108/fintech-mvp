import { formatCents } from "@/lib/money";
import { getAccount, getActiveHolds, getBalances, getCardsWithSpend } from "@/lib/queries";
import styles from "./dashboard.module.scss";

export const dynamic = "force-dynamic";

function LimitBar({ label, spend, limit }: { label: string; spend: number; limit: number }) {
  const pct = Math.min(100, (spend / limit) * 100);
  return (
    <div className={styles.limitrow}>
      <div className={styles.top}>
        <span>{label}</span>
        <span>
          <b>{formatCents(spend)}</b> / {formatCents(limit)}
        </span>
      </div>
      <div className={styles.bar}>
        <i className={pct > 80 ? styles.hot : undefined} style={{ width: `${pct}%` }} />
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

      <div className={styles.balances}>
        <div className={styles.stat}>
          <div className={styles.label}>Available</div>
          <div className={styles.value}>{formatCents(bal.availableCents)}</div>
          <div className={styles.note}>what new authorizations can spend</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.label}>Current</div>
          <div className={`${styles.value} ${styles.dim}`}>{formatCents(bal.currentCents)}</div>
          <div className={styles.note}>settled money: funding minus captures</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.label}>On hold</div>
          <div className={`${styles.value} ${styles.dim}`}>{formatCents(bal.heldCents)}</div>
          <div className={styles.note}>
            {activeHolds.length} active authorization{activeHolds.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>
      <p className={styles.explain}>
        Available = current − held: {formatCents(bal.heldCents)} is reserved by merchants but not
        yet captured, so only {formatCents(bal.availableCents)} can back new authorizations.
      </p>

      <h2>Cards</h2>
      <div className={styles.cardgrid}>
        {cards.map((c) => (
          <div className={styles.cardtile} key={c.id}>
            <div className={styles.holder}>{c.cardholder}</div>
            <div className={styles.pan}>···· {c.last4}</div>
            <LimitBar label="Today" spend={c.daySpendCents} limit={c.dailyLimitCents} />
            <LimitBar label="This month" spend={c.monthSpendCents} limit={c.monthlyLimitCents} />
            <div className={styles.pertx}>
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
                  <td className="dimtext">
                    {h.placedAt.toLocaleString("en-GB", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </td>
                  <td className="dimtext">
                    {h.expiresAt.toLocaleString("en-GB", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </td>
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
