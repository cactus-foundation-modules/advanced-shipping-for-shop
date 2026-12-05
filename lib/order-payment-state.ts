// shop.order-payment-state provider: keeps an order's delivery promise honest
// across a payment that has not happened yet.
//
// Shop calls this twice for a given order - when it is placed (and so first knows
// which payment method it is on) and again when the money lands. What it decides
// comes off one fact and nothing else: has the money arrived. Not the payment
// method, and not the provider's `confirmMode` - that was the first cut of this
// and it was wrong. Instant Bank Pay is an 'auto' method whose payment is only
// SUBMITTED at the checkout and collects a working day or two later, so an order
// on it sits unpaid exactly like a bank transfer does while its lines promise a
// date counted from a starting gun that has not fired. A card order is unpaid for
// the seconds between the order row and the confirmation, gets the lead time for
// those seconds, and is re-dated the moment it clears - which costs nothing and
// is the honest answer for a payment that then fails.
//
// The checkout's sentence is the one thing still tied to `confirmMode`, because
// that is about a job the shopper has to go and do rather than about when the
// money lands.
//
// The wording and the maths live next door in lib/deferred-delivery.ts (pure, and
// unit-tested); this file is the plumbing that fetches what they need.
import type { OrderPaymentStateInput, OrderPaymentStateResult } from '@/modules/shop/lib/order-payment-state'
import { getPaymentProvider } from '@/modules/shop/lib/payments/registry'
import { computeEstimate, effectiveShipDays } from '@/modules/advanced-shipping-for-shop/lib/estimate'
import { findTierOption } from '@/modules/advanced-shipping-for-shop/lib/resolve'
import { getProductDelivery } from '@/modules/advanced-shipping-for-shop/lib/delivery-cache'
import { getResolveContext } from '@/modules/advanced-shipping-for-shop/lib/context'
import { getSettingsCached } from '@/modules/advanced-shipping-for-shop/lib/db/settings'
import { addWorkingDays, nextWorkingDay, todayInZone } from '@/modules/advanced-shipping-for-shop/lib/working-days'
import {
  DELIVERY_FIELD_LABEL,
  DELIVERY_META_KEY,
  datedDeliveryBatch,
  deferredPaymentNote,
  paidDeliveryValue,
  readDeliveryLineState,
  unpaidDeliveryBatch,
  unpaidDeliveryValue,
  type DeliveryLineState,
} from '@/modules/advanced-shipping-for-shop/lib/deferred-delivery'

export async function restateDeliveryForPayment(
  { order, items }: OrderPaymentStateInput,
): Promise<OrderPaymentStateResult | null> {
  // Only lines this module actually promised something for. A basket of plain
  // products, or one ordered before this module was installed, carries no state
  // and is left exactly as it is.
  const ours = items
    .map((item) => ({ item, state: readDeliveryLineState(item.lineMeta?.data) }))
    .filter((row): row is { item: typeof row.item; state: DeliveryLineState } => row.state !== null)
    // A pre-order's date is the stock's own arrival date. Payment does not move
    // it, so it is neither restated as a lead time nor re-dated when paid.
    .filter((row) => !row.state.isPreOrder)
  if (ours.length === 0) return null

  const paid = order.paymentStatus === 'PAID'
  const fields: NonNullable<OrderPaymentStateResult['items']> = []

  if (!paid) {
    for (const { item, state } of ours) {
      // The bucket moves with the field: shop hides the field under the batch
      // heading, so a heading still naming the quoted date would be the only
      // thing the shopper reads.
      fields.push({
        itemId: item.id,
        fields: [{ label: DELIVERY_FIELD_LABEL, value: unpaidDeliveryValue(state) }],
        batch: unpaidDeliveryBatch(state),
      })
    }
    // The checkout sentence, on the other hand, is only worth saying about a
    // method that hands the shopper a job. On card, or on a bank payment
    // authorised there and then, telling them their dates start when the money
    // clears is noise about a wait they are not being asked to do anything about.
    // The basket-wide figure is the longest lead in it - the day the whole order
    // has landed, which is the one the shopper is really waiting on.
    const manual = getPaymentProvider(order.paymentMethod)?.confirmMode === 'manual'
    if (!manual) return { items: fields }
    const longest = ours.reduce((max, row) => Math.max(max, row.state.leadDays), 0)
    return { items: fields, note: deferredPaymentNote(longest > 0 ? longest : null) }
  }

  // Paid. Re-date every line from the day the money actually arrived, using the
  // service the shopper bought - so a transfer that sat for a fortnight gets a
  // fortnight-later date, not the one quoted when they clicked.
  const paidAt = order.paidAt ?? new Date()
  const [ctx, settings] = await Promise.all([getResolveContext(paidAt), getSettingsCached()])
  const shipDays = effectiveShipDays(settings)
  const paidDate = todayInZone(paidAt, ctx.timezone)

  for (const { item, state } of ours) {
    let targetDate: string | null = null

    // The live re-resolve is the better answer: it re-applies the cut-off, the
    // ship days and the holidays against the actual payment moment, exactly as a
    // fresh order would have been dated.
    if (item.productId) {
      const delivery = await getProductDelivery(item.productId, ctx)
      const tier = delivery ? findTierOption(delivery, state.tierKey) : null
      if (delivery && tier) {
        const est = computeEstimate({
          now: paidAt,
          timezone: ctx.timezone,
          holidays: ctx.holidays,
          timing: settings,
          tier: tier.modifiers,
          stock: delivery.stock,
        })
        if (est.available && est.targetDate) targetDate = est.targetDate
      }
    }

    // No live answer - the product is gone, the service was retired, or the line
    // is out of stock and set to block. The promise made at checkout still holds
    // and is still countable, so it is honoured from the payment date rather than
    // abandoned: this line has been paid for.
    if (!targetDate) {
      targetDate = addWorkingDays(nextWorkingDay(paidDate, ctx.holidays, shipDays), state.leadDays, ctx.holidays, shipDays)
    }

    fields.push({
      itemId: item.id,
      fields: [{ label: DELIVERY_FIELD_LABEL, value: paidDeliveryValue(state.tierText, targetDate, state.estimatedDates === true) }],
      // The new date kept as a date as well as a sentence, beside the quoted
      // one rather than over it, so the orders list can say when the line is
      // due without parsing it back out of the wording (lib/order-line-due-date.ts).
      data: { [DELIVERY_META_KEY]: { ...state, paidTargetDate: targetDate } },
      // And the bucket the line is listed under, re-dated with it - otherwise
      // the order lists the line under the quoted date's heading while its own
      // (hidden) field says the new one. A shop too old to read it ignores it.
      batch: datedDeliveryBatch(state.tierText, targetDate, state.estimatedDates === true),
    })
  }

  return { items: fields }
}
