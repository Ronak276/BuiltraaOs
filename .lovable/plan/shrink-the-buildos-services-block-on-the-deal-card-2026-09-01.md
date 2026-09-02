# Shrink the BuildOS Services block on the deal card

Today the deal card's Roadmap tab opens with a full-width BuildOS Services card: a two-column grid of service tiles with descriptions and buttons. It eats a large chunk of screen before the roadmap even starts.

## What changes

Replace the large card with a **compact one-line bar**, and move the full service set into a **slide-over panel**.

### 1. Compact bar (always visible, top of Roadmap tab)
A single slim row that reads:

```text
[✦] BuildOS Services   Feasibility · Design · Permit Runner · Bid-Out · Owner's Rep   [2 ordered]   View all →
```

- Sparkle icon + "BuildOS Services" label
- Condensed inline list of service names (truncates on small screens)
- A small "N ordered" badge when the deal has orders
- "View all" opens the slide-over
- Height goes from roughly a 400px card down to a ~56px bar

### 2. Slide-over panel ("Order a BuildOS service")
Opens from the right using the existing sheet/drawer component. Contains everything the old card had, with more room:

- Every first-party service as a row: name, price, short description
- "Order with Foreman" button per row (same handler as today) or an "Ordered" state
- Ordered services float to the top with a green marker
- "Browse Marketplace" link in the footer

On mobile the slide-over comes up as a bottom sheet.

### 3. Behavior kept identical
No change to what's orderable, pricing display, the Foreman ordering flow, or the marketplace links already embedded in each roadmap stage.

## Technical notes

- `BuildOSServicesPanel` in `src/routes/_authenticated/deals.$dealId.tsx` is rewritten as a trigger bar plus a `Sheet` (`side="right"`, responsive to bottom on mobile) from `@/components/ui/sheet`.
- Same props (`services`, `orderedServiceIds`, `onOrder`); `servicePrice` and the `type === "buildos"` filter reused as-is.
- Styling stays on existing tokens (`bg-card`, `border-border`, `text-primary`, rounded-2xl/3xl, font-display uppercase micro-labels).
