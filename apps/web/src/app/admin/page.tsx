"use client";

import { useState } from "react";

const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";

export default function AdminHomePage() {
  const [secret, setSecret] = useState("");
  const [tenants, setTenants] = useState<Array<{ id: string; slug: string; name: string }>>([]);
  const [error, setError] = useState<string | null>(null);

  async function loadTenants() {
    setError(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/admin/tenants`, {
        headers: { "x-internal-admin-secret": secret },
      });
      const data = (await res.json()) as { tenants?: typeof tenants };
      if (!res.ok) throw new Error(JSON.stringify(data));
      setTenants(data.tenants ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "forbidden");
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-8">
      <h1 className="text-2xl font-bold">Internal admin</h1>
      <p className="text-sm text-zinc-600">
        Requires <code className="rounded bg-zinc-100 px-1">ORVIA_INTERNAL_ADMIN_SECRET</code> — paste
        header value locally only.
      </p>
      <input
        type="password"
        className="w-full rounded border px-3 py-2 font-mono text-sm"
        placeholder="internal admin secret"
        value={secret}
        onChange={(e) => setSecret(e.target.value)}
      />
      <button
        type="button"
        className="rounded bg-zinc-900 px-4 py-2 text-sm text-white"
        onClick={() => void loadTenants()}
      >
        Load tenants
      </button>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b">
            <th className="py-2">Slug</th>
            <th className="py-2">Name</th>
            <th className="py-2">Id</th>
          </tr>
        </thead>
        <tbody>
          {tenants.map((t) => (
            <tr key={t.id} className="border-b border-zinc-100">
              <td className="py-2">{t.slug}</td>
              <td className="py-2">{t.name}</td>
              <td className="py-2 font-mono text-xs">{t.id}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
