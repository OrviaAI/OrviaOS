import Fastify, { type FastifyServerOptions } from "fastify";
import cors from "@fastify/cors";
import { jwtAuthPlugin } from "./plugins/jwt-auth.js";
import { inventoryRoutes } from "./routes/inventory.js";
import { healthRoutes } from "./routes/health.js";
import { sessionRoutes } from "./routes/session.js";
import { webhookStripeRoutes } from "./routes/webhooks/stripe.js";
import { webhookIntegrationRoutes } from "./routes/webhooks/integration.js";
import { webhookTwilioRoutes } from "./routes/webhooks/twilio.js";
import { webhookPostmarkRoutes } from "./routes/webhooks/postmark.js";
import { connectorRoutes } from "./routes/connectors.js";
import { loyaltyRoutes } from "./routes/loyalty.js";
import { authRoutes } from "./routes/auth.js";
import { billingRoutes } from "./routes/billing.js";
import { catalogSearchRoutes } from "./routes/catalog-search.js";
import { customerRoutes } from "./routes/customers.js";
import { marketingRoutes } from "./routes/marketing.js";
import { ragRoutes } from "./routes/rag.js";
import { reservationRoutes } from "./routes/reservations.js";
import { taxPromoRoutes } from "./routes/tax-promo.js";
import { coaReviewsRoutes } from "./routes/coa-reviews.js";
import { adminRoutes } from "./routes/admin.js";
import { statusRoutes } from "./routes/status.js";
import { onboardingRoutes } from "./routes/onboarding.js";
import { auditRoutes } from "./routes/audit.js";

export async function buildApp(opts?: FastifyServerOptions) {
  const app = Fastify({ logger: true, ...opts });

  await app.register(cors, {
    origin: process.env.CORS_ORIGINS?.split(",") ?? true,
  });

  await app.register(jwtAuthPlugin);
  await app.register(healthRoutes);
  await app.register(statusRoutes);
  await app.register(authRoutes);
  await app.register(sessionRoutes);
  await app.register(billingRoutes);
  await app.register(inventoryRoutes);
  await app.register(webhookStripeRoutes);
  await app.register(webhookIntegrationRoutes);
  await app.register(webhookTwilioRoutes);
  await app.register(webhookPostmarkRoutes);
  await app.register(connectorRoutes);
  await app.register(loyaltyRoutes);
  await app.register(catalogSearchRoutes);
  await app.register(customerRoutes);
  await app.register(marketingRoutes);
  await app.register(ragRoutes);
  await app.register(reservationRoutes);
  await app.register(taxPromoRoutes);
  await app.register(coaReviewsRoutes);
  await app.register(auditRoutes);
  await app.register(adminRoutes);
  await app.register(onboardingRoutes);

  return app;
}
