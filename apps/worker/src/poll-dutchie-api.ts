/** Invoke API-side Dutchie poll-all (worker stays thin; sync logic lives in @orvia/api). */
export async function pollDutchieConnectorsViaApi(): Promise<void> {
  const base = process.env.ORVIA_API_URL ?? "http://127.0.0.1:4000";
  const sec = process.env.ORVIA_INTERNAL_ADMIN_SECRET;
  if (!sec) {
    console.warn("[connector.poll] ORVIA_INTERNAL_ADMIN_SECRET unset — skipping");
    return;
  }

  const res = await fetch(`${base}/api/v1/admin/dutchie/poll-all`, {
    method: "POST",
    headers: { "x-internal-admin-secret": sec },
  });

  if (!res.ok) {
    console.error("[connector.poll] failed", res.status, await res.text());
    return;
  }

  const body = (await res.json()) as { polled?: number };
  console.log(`[connector.poll] polled=${body.polled ?? 0}`);
}
