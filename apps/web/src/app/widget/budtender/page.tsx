/** Embeddable budtender shell — load from `cdn.{platform}` in production; CSP via next.config headers (§R). */
export default function BudtenderWidgetPage() {
  return (
    <main className="min-h-screen bg-zinc-950 p-6 text-zinc-100">
      <h1 className="text-xl font-semibold">Budtender widget</h1>
      <p className="mt-2 text-sm text-zinc-400">
        Parent sites must allow frame-src and register origins for CORS / postMessage per integration guide.
      </p>
    </main>
  );
}
