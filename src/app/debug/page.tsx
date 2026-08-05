import { notFound } from "next/navigation";
import { getAccount, getActiveHolds, getCardsWithSpend } from "@/lib/queries";
import styles from "./debug.module.scss";
import { AuthorizationPanel, ClearingPanel, FundingPanel, ReplayPanel, SweepPanel } from "./panels";

export const dynamic = "force-dynamic";

export default async function DebugPage() {
  if (process.env.NODE_ENV === "production") notFound();

  const account = await getAccount();
  if (!account) return <p className="empty">No account found. Run the seed: npm run seed</p>;
  const [cards, holds] = await Promise.all([
    getCardsWithSpend(account.id),
    getActiveHolds(account.id),
  ]);

  return (
    <main>
      <h1>Debug panel</h1>
      <p className="sub">
        Fire signed webhooks at this app&apos;s own API. The HMAC secret stays on the server; the
        browser only ever posts form fields.
      </p>
      <div className={styles.grid}>
        <AuthorizationPanel cards={cards} />
        <ClearingPanel holds={holds} />
        <ReplayPanel />
        <SweepPanel />
        <FundingPanel />
      </div>
    </main>
  );
}
