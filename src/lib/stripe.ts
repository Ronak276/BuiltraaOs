// Client-side Stripe.js loader + environment resolver.
import { loadStripe, type Stripe } from "@stripe/stripe-js";

type StripeEnv = "sandbox" | "live";

export type StripeCheckoutSession = { clientSecret: string; liveMode: boolean };

const clientToken = (import.meta.env.VITE_PAYMENTS_CLIENT_TOKEN ||
  import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY ||
  "pk_test_51UGXa7CVdYVxO2DEtQlfp4waG5IL8lSnMqYqMdsUnvLUB29q7d6e7WDPBioAFiGTyFXP7We1pTPMus5fnMKQn8MB00w7N0KtA5") as string;

function paymentsEnvironment(): StripeEnv {
  if (clientToken?.startsWith("pk_test_")) return "sandbox";
  if (clientToken?.startsWith("pk_live_")) return "live";
  throw new Error(
    "Payments are not configured for this build. Add VITE_PAYMENTS_CLIENT_TOKEN to your .env file.",
  );
}

let stripePromise: Promise<Stripe | null> | null = null;

export function getStripe(overrideKey?: string): Promise<Stripe | null> {
  const token = overrideKey || clientToken;
  if (!token) return Promise.resolve(null);
  if (!stripePromise || (overrideKey && overrideKey !== clientToken)) {
    stripePromise = loadStripe(token);
  }
  return stripePromise;
}

export function getStripeEnvironment(): StripeEnv {
  return paymentsEnvironment();
}

export function paymentsAreConfigured(): boolean {
  return (
    clientToken?.startsWith("pk_test_") === true || clientToken?.startsWith("pk_live_") === true
  );
}
