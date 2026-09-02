// Modal dialog that renders Stripe Embedded Checkout for an existing checkout session.
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getStripe } from "@/lib/stripe";

interface Props {
  clientSecret: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
}

export function StripeCheckoutDialog({ clientSecret, open, onOpenChange, title }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto p-0">
        <DialogHeader className="px-6 pt-6 pb-2">
          <DialogTitle className="font-display">{title ?? "Secure checkout"}</DialogTitle>
        </DialogHeader>
        <div id="checkout" className="px-2 pb-4">
          {clientSecret ? (
            <EmbeddedCheckoutProvider
              stripe={getStripe()}
              options={{ fetchClientSecret: async () => clientSecret }}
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
