// Modal dialog that renders Stripe Embedded Checkout for an existing checkout session.
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getStripe, type StripeCheckoutSession } from "@/lib/stripe";

interface Props {
  session: StripeCheckoutSession | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
}

export function StripeCheckoutDialog({ session, open, onOpenChange, title }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto p-0">
        <DialogHeader className="px-6 pt-6 pb-2">
          <DialogTitle className="font-display">{title ?? "Secure checkout"}</DialogTitle>
          <DialogDescription>
            {session ? (
              <>
                <strong className="mr-2 text-foreground">Stripe {session.liveMode ? "Live Mode" : "Test Mode"}</strong>
                {session.liveMode ? "Payments are charged to your payment method." : "Test payments do not charge real funds."}
              </>
            ) : "Waiting for Stripe to confirm the checkout mode."}
          </DialogDescription>
        </DialogHeader>
        <div id="checkout" className="px-2 pb-4">
          {session ? (
            <EmbeddedCheckoutProvider
              stripe={getStripe()}
              options={{ fetchClientSecret: async () => session.clientSecret }}
            >
              <EmbeddedCheckout />
            </EmbeddedCheckoutProvider>
          ) : (
            <div className="py-16 text-center text-sm text-muted-foreground">
              Preparing checkout…
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
