/**
 * k6 load script — catalog search + health (run with API & DB available).
 * Usage: `k6 run loadtests/catalog.js`
 */
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  vus: 10,
  duration: "30s",
};

const BASE = __ENV.API_BASE || "http://127.0.0.1:4000";
const TOKEN = __ENV.API_TOKEN || "";

export default function () {
  const params = {
    headers: TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {},
  };
  const health = http.get(`${BASE}/api/v1/status/summary`);
  check(health, { "status 200": (r) => r.status === 200 });

  const webhook = http.post(
    `${BASE}/webhooks/integration/dutchie_plus`,
    JSON.stringify({ event_id: `k6-${__VU}-${__ITER}`, items: [] }),
    {
      headers: {
        "Content-Type": "application/json",
        "x-tenant-id": __ENV.TENANT_ID || "00000000-0000-0000-0000-000000000000",
      },
    }
  );
  check(webhook, { "webhook accepted or 400": (r) => r.status >= 200 && r.status < 500 });

  if (TOKEN) {
    const url = `${BASE}/api/v1/catalog/search?q=test`;
    const res = http.get(url, params);
    check(res, { "search ok": (r) => r.status === 200 || r.status === 503 });
  }

  sleep(1);
}
