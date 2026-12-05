import { describe, it, expect } from 'vitest'
import {
  DELIVERY_META_KEY,
  datedDeliveryBatch,
  deferredPaymentNote,
  formatWorkingDays,
  isDeliveryLineState,
  lineDueDate,
  paidDeliveryValue,
  readDeliveryLineState,
  unpaidDeliveryBatch,
  unpaidDeliveryValue,
  type DeliveryLineState,
} from '@/modules/advanced-shipping-for-shop/lib/deferred-delivery'

const STATE: DeliveryLineState = {
  tierKey: 'standard',
  tierText: 'Standard Delivery',
  leadDays: 5,
  targetDate: '2026-07-31',
  isPreOrder: false,
}

describe('formatWorkingDays', () => {
  it('singularises one day', () => {
    expect(formatWorkingDays(1)).toBe('1 working day')
    expect(formatWorkingDays(5)).toBe('5 working days')
  })
})

describe('unpaidDeliveryValue', () => {
  it('states the lead time and what starts it, never a date', () => {
    expect(unpaidDeliveryValue(STATE)).toBe('Standard Delivery - 5 working days from when your payment reaches us')
  })
  it('keeps the service wording the order was placed with', () => {
    expect(unpaidDeliveryValue({ ...STATE, tierText: 'Full installation', leadDays: 10 }))
      .toBe('Full installation - 10 working days from when your payment reaches us')
  })
  it('says the plain thing when there is no lead to quote', () => {
    expect(unpaidDeliveryValue({ ...STATE, leadDays: 0 })).toBe('Standard Delivery - dispatched once your payment reaches us')
  })
})

describe('paidDeliveryValue', () => {
  it('reads exactly as the basket promised it', () => {
    expect(paidDeliveryValue('Standard Delivery', '2026-07-29')).toBe('Standard Delivery - by Wednesday 29th of July')
    expect(paidDeliveryValue('Booth Delivery', '2026-07-29', true)).toBe('Booth Delivery, estimated by Wednesday 29th of July')
  })
})

describe('deferredPaymentNote', () => {
  it('names the basket lead when there is one', () => {
    expect(deferredPaymentNote(5)).toContain('5 working days from the day it clears')
    expect(deferredPaymentNote(5)).toContain('start from the day it clears rather than today')
  })
  it('drops the figure rather than trailing off when there is none', () => {
    expect(deferredPaymentNote(null)).not.toContain('working days from the day')
    expect(deferredPaymentNote(0)).not.toContain('working days from the day')
  })
})

describe('readDeliveryLineState', () => {
  it('reads back what the resolver wrote', () => {
    expect(readDeliveryLineState({ [DELIVERY_META_KEY]: STATE })).toEqual(STATE)
  })
  it('is null for a line this module never touched', () => {
    expect(readDeliveryLineState(undefined)).toBeNull()
    expect(readDeliveryLineState({ someOtherModule: { colour: 'red' } })).toBeNull()
  })
  it('refuses a half-written state rather than trusting it', () => {
    // An order placed by an older version of this module carries no state at all,
    // and a partial one would produce a sentence with "undefined" in it.
    expect(isDeliveryLineState({ tierKey: 'standard' })).toBe(false)
    expect(readDeliveryLineState({ [DELIVERY_META_KEY]: { tierKey: 'standard', tierText: 'Standard' } })).toBeNull()
  })
})

describe('lineDueDate', () => {
  it('is the quoted day on a paid line that was never re-dated', () => {
    expect(lineDueDate(STATE, true)).toBe('2026-07-31')
  })
  it('is the re-dated day once a payment has moved it', () => {
    expect(lineDueDate({ ...STATE, paidTargetDate: '2026-08-04' }, true)).toBe('2026-08-04')
  })
  it('has no day for an unpaid line, which states a lead time instead', () => {
    expect(lineDueDate(STATE, false)).toBeNull()
  })
  it("is a pre-order's own day whether or not it is paid", () => {
    expect(lineDueDate({ ...STATE, isPreOrder: true }, false)).toBe('2026-07-31')
  })
  it('refuses a re-dated day that is not text', () => {
    expect(isDeliveryLineState({ ...STATE, paidTargetDate: 20260804 })).toBe(false)
  })
})

describe('datedDeliveryBatch', () => {
  it('buckets by the date and states it the same way as the field', () => {
    expect(datedDeliveryBatch('Installation', '2026-11-17')).toEqual({
      id: '2026-11-17',
      sort: '2026-11-17',
      heading: 'Arrives by Tuesday 17th of November',
      uniformHeading: paidDeliveryValue('Installation', '2026-11-17'),
      detail: 'Installation',
      fieldLabel: 'Delivery',
    })
  })

  it('carries the estimated flag, and words both headings as an estimate', () => {
    const batch = datedDeliveryBatch('Booth Delivery', '2026-11-17', true)
    expect(batch.estimated).toBe(true)
    expect(batch.heading).toBe('Estimated by Tuesday 17th of November')
    expect(batch.uniformHeading).toBe('Booth Delivery, estimated by Tuesday 17th of November')
  })

  it('writes no estimated key at all on a plain date', () => {
    expect('estimated' in datedDeliveryBatch('Standard Delivery', '2026-11-17')).toBe(false)
  })
})

describe('unpaidDeliveryBatch', () => {
  it('buckets by the lead time, never by the quoted date', () => {
    const batch = unpaidDeliveryBatch(STATE)
    expect(batch.id).toBe('lead:5')
    expect(batch.id).not.toContain(STATE.targetDate)
    expect(batch.heading).toBe('5 working days from when your payment reaches us')
    expect(batch.uniformHeading).toBe(unpaidDeliveryValue(STATE))
    expect(batch.detail).toBe('Standard Delivery')
    expect(batch.fieldLabel).toBe('Delivery')
  })

  it('sorts shorter leads first and after any dated bucket', () => {
    const five = unpaidDeliveryBatch(STATE).sort
    const twelve = unpaidDeliveryBatch({ ...STATE, leadDays: 12 }).sort
    expect(five < twelve).toBe(true)
    expect(datedDeliveryBatch('Standard Delivery', '2099-12-31').sort < five).toBe(true)
  })

  it('says dispatch on payment when there is no lead to count', () => {
    expect(unpaidDeliveryBatch({ ...STATE, leadDays: 0 }).heading).toBe('Dispatched once your payment reaches us')
  })

  it('keeps the estimated flag of a service that words its dates as estimates', () => {
    expect(unpaidDeliveryBatch({ ...STATE, estimatedDates: true }).estimated).toBe(true)
    expect('estimated' in unpaidDeliveryBatch(STATE)).toBe(false)
  })
})
