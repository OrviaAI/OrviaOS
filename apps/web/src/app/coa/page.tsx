"use client";

import { useState } from "react";

const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";

export default function CoaLabPage() {
  const [token, setToken] = useState("");
  const [batchId, setBatchId] = useState("");
  const [documentKey, setDocumentKey] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  async function saveCoa() {
    setMessage(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/batches/${batchId}/coa`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: token ? `Bearer ${token}` : "",
        },
        body: JSON.stringify({
          coaDocumentKey: documentKey || undefined,
          coaProviderRef: documentKey ? "manual_upload" : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(JSON.stringify(data));
      setMessage("Saved");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "failed");
    }
  }

  return (
    <main className="mx-auto max-w-lg space-y-6 p-8">
      <h1 className="text-2xl font-bold">COA document</h1>
      <p className="text-sm text-zinc-600">
        Links storage key / lab reference via{" "}
        <code className="rounded bg-zinc-100 px-1">PATCH /api/v1/batches/:batchId/coa</code>
      </p>
      <label className="block text-sm">
        Bearer token
        <input
          className="mt-1 w-full rounded border px-3 py-2 font-mono text-sm"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        Batch ID
        <input
          className="mt-1 w-full rounded border px-3 py-2 font-mono text-sm"
          value={batchId}
          onChange={(e) => setBatchId(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        COA document key (S3 key or blob ref)
        <input
          className="mt-1 w-full rounded border px-3 py-2 font-mono text-sm"
          value={documentKey}
          onChange={(e) => setDocumentKey(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="rounded bg-zinc-900 px-4 py-2 text-sm text-white"
        onClick={() => void saveCoa()}
      >
        Save
      </button>
      {message ? <p className="text-sm text-zinc-700">{message}</p> : null}
    </main>
  );
}
