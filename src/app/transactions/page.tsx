import Link from "next/link";
import { formatCents } from "@/lib/money";
import { getAccount, getLedgerEvents, getRawLedger, type LedgerEvent } from "@/lib/queries";
import styles from "./transactions.module.scss";

export const dynamic = "force-dynamic";

const kindLabel: Record<LedgerEvent["kind"], string> = {
  funding: "Funding",
  hold_place: "Hold placed",
  capture: "Captured",
  hold_expired: "Hold expired",
};

function EventChip({ e }: { e: LedgerEvent }) {
  if (e.kind === "funding") return <span className="chip funding">funding</span>;
  if (e.kind === "capture") return <span className="chip captured">captured</span>;
  if (e.kind === "hold_expired") return <span className="chip expired">expired</span>;
  return <span className={`chip ${e.holdStatus ?? "active"}`}>{e.holdStatus ?? "active"}</span>;
}

function fmtWhen(d: Date): string {
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function ActivityView({ accountId }: { accountId: string }) {
  const events = await getLedgerEvents(accountId);
  return (
    <div className="panel">
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>Event</th>
            <th>Card</th>
            <th>Status</th>
            <th className="num">Amount</th>
            <th className="num">Available after</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id}>
              <td className="dimtext" style={{ whiteSpace: "nowrap" }}>
                {fmtWhen(e.at)}
              </td>
              <td>
                {kindLabel[e.kind]}
                {e.merchant ? <span className="dimtext"> · {e.merchant}</span> : null}
                {e.kind === "capture" &&
                e.holdAmountCents !== null &&
                e.holdAmountCents !== e.amountCents ? (
                  <div className="fainttext">hold was {formatCents(e.holdAmountCents)}</div>
                ) : null}
              </td>
              <td className="dimtext">{e.cardLabel ?? "—"}</td>
              <td>
                <EventChip e={e} />
              </td>
              <td
                className={`num ${e.kind === "funding" || e.kind === "hold_expired" ? "pos" : "neg"}`}
              >
                {e.kind === "funding" || e.kind === "hold_expired" ? "+" : "−"}
                {formatCents(e.amountCents)}
              </td>
              <td className="num dimtext">{formatCents(e.availableAfterCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function RawView() {
  const { entries, totalCents } = await getRawLedger();
  let lastPair = -1;
  let shade = false;
  return (
    <div className="panel">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Account</th>
            <th>Type</th>
            <th className="num">Debit</th>
            <th className="num">Credit</th>
            <th>Hold</th>
            <th>Memo</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((r) => {
            if (r.pairKey !== lastPair) {
              shade = !shade;
              lastPair = r.pairKey;
            }
            return (
              <tr key={r.id} className={shade ? styles.pairB : styles.pairA}>
                <td className="dimtext">{r.id}</td>
                <td>
                  <span
                    className={r.accountRef.startsWith("SYSTEM:") ? styles.sysref : styles.acctref}
                  >
                    {r.accountRef.startsWith("ACCOUNT:") ? "ACCOUNT" : r.accountRef}
                  </span>
                </td>
                <td className="dimtext">{r.entryType}</td>
                <td className="num">{r.amountCents > 0 ? formatCents(r.amountCents) : ""}</td>
                <td className="num">{r.amountCents < 0 ? formatCents(-r.amountCents) : ""}</td>
                <td className={styles.uuid}>{r.holdId ? r.holdId.slice(0, 8) : ""}</td>
                <td className="fainttext">{r.memo ?? ""}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>Σ over every row</td>
            <td className="num" colSpan={2}>
              {formatCents(totalCents)}
            </td>
            <td colSpan={2}>always zero, by construction</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export default async function Transactions({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  const raw = view === "raw";
  const account = await getAccount();
  if (!account) return <p className="empty">No account found. Run the seed: npm run seed</p>;

  return (
    <main>
      <h1>Transactions</h1>
      <p className="sub">
        {raw
          ? "The actual ledger rows: every event is a debit/credit pair against a system account."
          : "The ledger as humans read it - one row per economic event, newest first."}
      </p>
      <div className={styles.toggle}>
        <Link href="/transactions" className={raw ? undefined : styles.on}>
          Activity
        </Link>
        <Link href="/transactions?view=raw" className={raw ? styles.on : undefined}>
          Raw double-entry
        </Link>
      </div>
      {raw ? <RawView /> : <ActivityView accountId={account.id} />}
    </main>
  );
}
