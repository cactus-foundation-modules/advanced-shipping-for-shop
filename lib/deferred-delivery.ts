// The wording and date maths for an order whose payment has not been taken yet.
// Pure: no database, no request context, no shop imports - so the unit tests pin
// it directly and the seam provider next door is left as plumbing.
//
// The problem it solves: a delivery date is counted from the day the order is
// DISPATCHED, and nothing is dispatched before it is paid for. On a method that
// takes the money at the checkout those are the same afternoon, so the date the
// basket promised stands. On bank transfer they are not: the shopper can sit on
// it for a fortnight, and a line still reading "Delivery by Tuesday the 5th" is
// then simply a false promise, made by us, in writing, on their receipt.
//
// So an unpaid line states the promise the only way it can honestly be stated -
// as a lead time, counted from whenever the money lands - and becomes a date
// again the moment it does.
import { formatDeliveryDate } from '@/modules/advanced-shipping-for-shop/lib/working-days'
import { dateBy } from '@/modules/advanced-shipping-for-shop/lib/tier-labels'

// What the cart-line resolver snapshots onto the order line so the promise can be
// restated later without re-reading it out of its own sentence. Namespaced,
// because every resolver's data shares one bag on the line (shop's LineMeta.data).
export const DELIVERY_META_KEY = 'ashDelivery'

export type DeliveryLineState = {
  // The service the shopper bought, so a restatement re-dates that one and not
  // the shop's default.
  tierKey: string
  // The service as it is named on the line - the wording is settled at order
  // time and never re-derived, so it cannot drift under a shopper who has
  // already paid.
  tierText: string
  // Working days from the order to the date it was quoted: the promise itself,
  // independent of when the clock starts. What an unpaid line states, and the
  // fallback for re-dating a paid one whose service has since been reconfigured.
  leadDays: number
  // The date quoted when the order was placed, kept for the audit trail.
  targetDate: string
  // The service words its dates as estimates (lib/tier-labels.ts). Absent on
  // lines written before the switch existed, which read as plain dates.
  estimatedDates?: boolean
  // The date the line was re-dated to when the money landed (see
  // lib/order-payment-state.ts), which is the promise that stands from then on.
  // Absent until then, and on every line paid before this was kept - where the
  // quoted date is the best there is.
  paidTargetDate?: string
  // A pre-order's date comes from the stock's own arrival, not from dispatch
  // timing, so payment does not move it and it is never restated as a lead time.
  isPreOrder: boolean
}

export function isDeliveryLineState(value: unknown): value is DeliveryLineState {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v.tierKey === 'string'
    && typeof v.tierText === 'string'
    && typeof v.leadDays === 'number'
    && typeof v.targetDate === 'string'
    && (v.paidTargetDate === undefined || typeof v.paidTargetDate === 'string')
    && typeof v.isPreOrder === 'boolean'
}

// Reads this module's state back off a stored line snapshot, or null when the
// line was never ours (a plain product, or one ordered before this existed).
export function readDeliveryLineState(data: Record<string, unknown> | undefined): DeliveryLineState | null {
  const raw = data?.[DELIVERY_META_KEY]
  return isDeliveryLineState(raw) ? raw : null
}

// The day a line is due at the customer's door, as its promise now stands, or
// null when it has no date to give. A pre-order is due when its stock arrives,
// paid or not. Anything else is counted from dispatch and nothing is dispatched
// unpaid, so an unpaid line states a lead time rather than a date (see
// unpaidDeliveryValue) and has no day to answer with. A paid one is due on the
// day the payment re-dated it to, or the quoted day where it never was.
export function lineDueDate(state: DeliveryLineState, paid: boolean): string | null {
  if (state.isPreOrder) return state.targetDate
  if (!paid) return null
  return state.paidTargetDate ?? state.targetDate
}

// The label the order line's delivery field is filed under. Fixed, because it is
// the identity shop merges a restatement on.
export const DELIVERY_FIELD_LABEL = 'Delivery'

// "5 working days" / "1 working day" - a count nobody has to decode.
export function formatWorkingDays(days: number): string {
  return `${days} working day${days === 1 ? '' : 's'}`
}

// What an unpaid line says. Deliberately not a date: it states the promise and
// what starts it, in that order, so a shopper who has not sent the money yet can
// see exactly what they are holding up.
export function unpaidDeliveryValue(state: DeliveryLineState): string {
  if (state.leadDays <= 0) return `${state.tierText} - dispatched once your payment reaches us`
  return `${state.tierText} - ${formatWorkingDays(state.leadDays)} from when your payment reaches us`
}

// What a paid line says: the ordinary promise again, on a date counted from the
// day the money actually arrived. A service switched to estimated dates says so
// ("Booth Delivery, estimated by ..."); every other keeps the plain form.
export function paidDeliveryValue(tierText: string, targetDate: string, estimated = false): string {
  const date = formatDeliveryDate(targetDate)
  return estimated ? `${tierText}, estimated by ${date}` : `${tierText} - by ${date}`
}

// The checkout's one sentence about a method that does not take the money now.
// `leadDays` is the longest lead in the basket - the day everything has arrived
// by, which is the figure the shopper is actually waiting on. Omitted when no
// line has a lead worth quoting, so the sentence never trails off into nothing.
export function deferredPaymentNote(leadDays: number | null): string {
  const lead = leadDays != null && leadDays > 0
    ? ` For this order that is ${formatWorkingDays(leadDays)} from the day it clears.`
    : ''
  return `Nothing is dispatched until your payment reaches us, so your delivery dates start from the day it clears rather than today.${lead} Until then your order shows the delivery time in working days instead of a date.`
}

// The display bucket a line is listed under on a surface that shows a whole order
// at once (shop's LineMetaBatch, kept structural here so this file stays free of
// shop imports). It states the same promise as the Delivery field - shop hides
// that field under the heading - so the two are built side by side, here, and a
// line that is restated gets both or neither. A field restated without its batch
// is how an order ends up printing the quoted date over a line that has since
// been re-dated.
export type DeliveryBatch = {
  id: string
  sort: string
  heading: string
  uniformHeading: string
  detail: string
  fieldLabel: string
  estimated?: true
}

// A line with a date: everything landing that day is one bucket (the ISO date is
// both its identity and its sort, so buckets run soonest first). The heading
// states the date alone, for a bucket whose lines are on different services; the
// uniform heading is the line's whole sentence, for one where they all agree.
// `estimated` is only written when true, so a plain date's batch is unchanged
// from before the switch existed.
export function datedDeliveryBatch(tierText: string, targetDate: string, estimated = false): DeliveryBatch {
  return {
    id: targetDate,
    sort: targetDate,
    heading: dateBy(formatDeliveryDate(targetDate), estimated),
    uniformHeading: paidDeliveryValue(tierText, targetDate, estimated),
    detail: tierText,
    fieldLabel: DELIVERY_FIELD_LABEL,
    ...(estimated ? { estimated: true as const } : {}),
  }
}

// An unpaid line has no date to be bucketed by, only a lead time counted from a
// payment that has not happened, so that is what buckets it: lines on the same
// lead arrive together whenever the money lands. The prefix keeps these ids out
// of the way of a dated bucket's ISO date and sorts them after it (a pre-order
// in the same basket keeps its real date), shortest lead first.
export function unpaidDeliveryBatch(state: DeliveryLineState): DeliveryBatch {
  const lead = Math.max(0, state.leadDays)
  return {
    id: `lead:${lead}`,
    sort: `lead:${String(lead).padStart(4, '0')}`,
    heading: lead === 0
      ? 'Dispatched once your payment reaches us'
      : `${formatWorkingDays(lead)} from when your payment reaches us`,
    uniformHeading: unpaidDeliveryValue(state),
    detail: state.tierText,
    fieldLabel: DELIVERY_FIELD_LABEL,
    ...(state.estimatedDates ? { estimated: true as const } : {}),
  }
}
