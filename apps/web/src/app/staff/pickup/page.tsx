"use client";

import { useState } from "react";

const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";

type QueueRow = {
  id: string;
  status: string;
  pickupQueuePosition: number | null;
  holdUntil: string;
};

export default function PickupQueuePage() {
  const [token, setToken] = useState("");
  const [locationId, setLocationId] = useState("");
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function loadQueue() {
    setError(null);
    try {
      const qs = new URLSearchParams({ locationId });
      const res = await fetch(`${apiBase}/api/v1/reservations/pickup-queue?${qs}`, {
        headers: { Authorization: token ? `Bearer ${token}` : "" },
      });
      const data = (await res.json()) as { queue?: QueueRow[] };
      if (!res.ok) throw new Error(JSON.stringify(data));
      setQueue(data.queue ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "load_failed");
    }
  }

  async function act(path: string, body?: Record<string, unknown>) {
    setError(null);
    try {
      const res = await fetch(`${apiBase}${path}`, {
        method: "POST",
        headers: {
          Authorization: token ? `Bearer ${token}` : "",
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(JSON.stringify(data));
      await loadQueue();
    } catch (e) {
      setError(e instanceof Error ? e.message : "request_failed");
    }
  }

  async function claimReservation(id: string) {
    setBusyId(id);
    try {
      await act(`/api/v1/reservations/${id}/claim`);
    } finally {
      setBusyId(null);
    }
  }

  async function completeReservation(id: string) {
    setBusyId(id);
    try {
      await act(`/api/v1/reservations/${id}/complete`);
    } finally {
      setBusyId(null);
    }
  }

  async function releaseReservation(id: string) {
    setBusyId(id);
    try {
      await act(`/api/v1/reservations/release`, { reservationId: id });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-8">
      <h1 className="text-2xl font-bold">Pickup queue</h1>
      <p className="text-sm text-zinc-600">
        Staff view —{" "}
        <code className="rounded bg-zinc-100 px-1">GET /api/v1/reservations/pickup-queue</code> plus claim /
        complete / release.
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
        Location ID (uuid)
        <input
          className="mt-1 w-full rounded border px-3 py-2 font-mono text-sm"
          value={locationId}
          onChange={(e) => setLocationId(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="rounded bg-zinc-900 px-4 py-2 text-sm text-white"
        onClick={() => void loadQueue()}
      >
        Load queue
      </button>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <ul className="space-y-3">
        {queue.map((q) => (
          <li
            key={q.id}
            className="flex flex-col gap-2 rounded border border-zinc-200 px-3 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1">
              <span className="font-mono text-xs">{q.id}</span>
              <div className="flex flex-wrap gap-2 text-xs text-zinc-600">
                <span className="rounded bg-zinc-100 px-2 py-0.5 font-medium uppercase tracking-wide text-zinc-800">
                  {q.status}
                </span>
                <span>#{q.pickupQueuePosition ?? "—"}</span>
                <span>hold {new Date(q.holdUntil).toLocaleString()}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyId === q.id || q.status !== "held"}
                className="rounded border border-zinc-300 px-3 py-1.5 text-xs disabled:opacity-40"
                onClick={() => void claimReservation(q.id)}
              >
                Claim
              </button>
              <button
                type="button"
                disabled={busyId === q.id || q.status !== "claimed"}
                className="rounded border border-zinc-300 px-3 py-1.5 text-xs disabled:opacity-40"
                onClick={() => void completeReservation(q.id)}
              >
                Complete
              </button>
              <button
                type="button"
                disabled={busyId === q.id || (q.status !== "held" && q.status !== "claimed")}
                className="rounded border border-amber-300 px-3 py-1.5 text-xs text-amber-900 disabled:opacity-40"
                onClick={() => void releaseReservation(q.id)}
              >
                Release
              </button>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
