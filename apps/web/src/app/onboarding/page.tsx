"use client";

import { useEffect, useState } from "react";

const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";

type Steps = Record<string, boolean>;

export default function OnboardingPage() {
  const [token, setToken] = useState("");
  const [steps, setSteps] = useState<Steps | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [verification, setVerification] = useState<unknown>(null);

  useEffect(() => {
    const t =
      typeof window !== "undefined"
        ? window.localStorage.getItem("orvia_access_token") ?? ""
        : "";
    setToken(t);
  }, []);

  async function loadProgress() {
    setMessage(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/onboarding/progress`, {
        headers: {
          Authorization: token ? `Bearer ${token}` : "",
        },
      });
      const data = (await res.json()) as { steps?: Steps };
      if (!res.ok) throw new Error(JSON.stringify(data));
      setSteps(data.steps ?? {});
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "load_failed");
    }
  }

  async function loadVerification() {
    setMessage(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/onboarding/verification`, {
        headers: {
          Authorization: token ? `Bearer ${token}` : "",
        },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(JSON.stringify(data));
      setVerification(data);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "verification_failed");
    }
  }

  async function saveStep(key: string, value: boolean) {
    setMessage(null);
    const next = { ...(steps ?? {}), [key]: value };
    try {
      const res = await fetch(`${apiBase}/api/v1/onboarding/progress`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: token ? `Bearer ${token}` : "",
        },
        body: JSON.stringify({ steps: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(JSON.stringify(data));
      setSteps((data as { steps?: Steps }).steps ?? next);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "save_failed");
    }
  }

  return (
    <main className="mx-auto max-w-lg space-y-6 p-8">
      <h1 className="text-2xl font-bold">Get started</h1>
      <p className="text-sm text-zinc-600">
        Paste a bootstrap or login token into localStorage key{" "}
        <code className="rounded bg-zinc-100 px-1">orvia_access_token</code> for authenticated steps,
        or call <code className="rounded bg-zinc-100 px-1">POST /api/v1/auth/bootstrap</code> against the API.
      </p>

      <label className="block text-sm font-medium text-zinc-700">
        Bearer token
        <input
          className="mt-1 w-full rounded border border-zinc-300 px-3 py-2 font-mono text-sm"
          value={token}
          onChange={(e) => {
            setToken(e.target.value);
            window.localStorage.setItem("orvia_access_token", e.target.value);
          }}
          placeholder="eyJhbGciOi..."
        />
      </label>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded bg-zinc-900 px-4 py-2 text-sm text-white"
          onClick={() => void loadProgress()}
        >
          Load progress
        </button>
        <button
          type="button"
          className="rounded border border-zinc-400 px-4 py-2 text-sm text-zinc-800"
          onClick={() => void loadVerification()}
        >
          Run automated gates
        </button>
      </div>

      {verification ? (
        <section className="rounded border border-zinc-200 bg-zinc-50 p-4 text-sm">
          <h2 className="font-semibold text-zinc-900">Verification snapshot</h2>
          <pre className="mt-2 overflow-x-auto text-xs text-zinc-700">
            {JSON.stringify(verification, null, 2)}
          </pre>
        </section>
      ) : null}

      {message ? <p className="text-sm text-red-600">{message}</p> : null}

      <ol className="list-decimal space-y-4 pl-5 text-zinc-800">
        <li className="space-y-2">
          <div>Create organization & pay (Stripe Checkout)</div>
          <ToggleRow
            active={!!steps?.stripe_checkout}
            onToggle={() => void saveStep("stripe_checkout", !steps?.stripe_checkout)}
          />
        </li>
        <li className="space-y-2">
          <div>Connect POS (Dutchie OAuth / API key)</div>
          <ToggleRow
            active={!!steps?.pos_connected}
            onToggle={() => void saveStep("pos_connected", !steps?.pos_connected)}
          />
        </li>
        <li className="space-y-2">
          <div>Import customers & catalog</div>
          <ToggleRow
            active={!!steps?.customer_import}
            onToggle={() => void saveStep("customer_import", !steps?.customer_import)}
          />
        </li>
        <li className="space-y-2">
          <div>Branding & widgets</div>
          <ToggleRow
            active={!!steps?.branding}
            onToggle={() => void saveStep("branding", !steps?.branding)}
          />
        </li>
        <li className="space-y-2">
          <div>Go-live checklist acknowledged</div>
          <ToggleRow
            active={!!steps?.go_live_ack}
            onToggle={() => void saveStep("go_live_ack", !steps?.go_live_ack)}
          />
        </li>
      </ol>
    </main>
  );
}

function ToggleRow(props: { active: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onToggle}
      className={`rounded border px-3 py-1 text-sm ${
        props.active ? "border-green-600 bg-green-50 text-green-900" : "border-zinc-300 bg-white"
      }`}
    >
      {props.active ? "Done" : "Mark done"}
    </button>
  );
}
