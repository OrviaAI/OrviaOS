import { prisma } from "@orvia/db";

/** Compare ledger sums to loyalty account balances (idempotent migration safety). */
export async function reconcileLoyaltyBalances(): Promise<void> {
  const accounts = await prisma.loyaltyAccount.findMany({ take: 200 });
  for (const a of accounts) {
    const sum = await prisma.loyaltyLedgerEntry.aggregate({
      where: { tenantId: a.tenantId, customerId: a.customerId },
      _sum: { deltaPoints: true },
    });
    const ledgerTotal = sum._sum.deltaPoints ?? 0;
    if (ledgerTotal !== a.balancePoints) {
      console.warn(
        `[loyalty.reconcile] mismatch tenant=${a.tenantId} customer=${a.customerId} ledger=${ledgerTotal} account=${a.balancePoints}`
      );
    }
  }
}
