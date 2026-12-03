// How a delivery service is worded and priced for a shopper. Pure arithmetic and
// string building - no database, no request context - so both the server-side
// cart-line resolver and the storefront's own client islands can use it and the
// wording can never drift between the basket and the product page.
//
// A service's price is a flat figure per line, and its wording is assembled in
// two shapes: one flat label (for a dropdown or a radio) and the same parts
// pre-split for the summary card the basket renders.

// The parts of a service this file needs to price it. Structural, so both the
// resolved tier (lib/resolve.ts) and a plain API row satisfy it without either
// side importing the other.
export type PricedTier = { price: string }

// The amount a service adds to a line. Rounded to the penny so the optimistic
// client figure matches the server's.
export function effectiveTierPrice(t: PricedTier): number {
  return Math.round((Number(t.price) || 0) * 100) / 100
}

// How a date is worded depends on the service it belongs to. By default a date
// is stated plainly ("Arrives by Friday 4th of September", "Flat-Pack by
// Friday"). A service the owner has switched to estimated dates (Delivery >
// Services, "Show dates as estimates") says so instead ("Estimated by ...",
// "Booth Delivery, estimated by Friday") - for a service whose day depends on
// somebody else's lorry and is honestly a forecast. Built here and only here, so
// the product page, the basket, the checkout and the order line cannot disagree.
export function dateBy(date: string, estimated: boolean): string {
  return estimated ? `Estimated by ${date}` : `Arrives by ${date}`
}

export function serviceDateBy(service: string, date: string, estimated: boolean): string {
  return estimated ? `${service}, estimated by ${date}` : `${service} by ${date}`
}

export function tierOptionLabel(label: string, price: number, symbol: string, byLabel: string | null, estimated = false): string {
  const base = byLabel ? serviceDateBy(label, byLabel, estimated) : label
  if (price <= 0) return `${base} (included)`
  return `${base} (+${symbol}${price.toFixed(2)})`
}

// The same option, broken into the parts the basket's summary presentation lays
// out - so the basket never has to pick a label apart to find the date, the
// service or the price. `headline` is what the line reads once this service is
// the chosen one, `switchLabel` is the compact wording on the chip that swaps to
// it, and `priceLabel` is the price on its own.
export function tierOptionSummary(
  label: string, price: number, symbol: string, byLabel: string | null, dateLabel: string | null, estimated = false,
) {
  return {
    headline: dateLabel ? dateBy(dateLabel, estimated) : label,
    secondary: dateLabel ? label : undefined,
    switchLabel: byLabel ? serviceDateBy(label, byLabel, estimated) : label,
    priceLabel: price <= 0 ? 'Free' : `+${symbol}${price.toFixed(2)}`,
  }
}
