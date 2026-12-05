import { describe, it, expect, vi, beforeEach } from 'vitest'

// The restatement re-dates a line's Delivery field AND the batch it is listed
// under, together - a re-dated field under the quoted date's heading is the bug
// this pins. The lookups are mocked so the fallback path (re-date from the lead
// time) decides the date: it is the same date maths either way.
vi.mock('@/modules/shop/lib/payments/registry', () => ({ getPaymentProvider: vi.fn(() => ({ confirmMode: 'manual' })) }))
vi.mock('@/modules/advanced-shipping-for-shop/lib/delivery-cache', () => ({ getProductDelivery: vi.fn(async () => null) }))
vi.mock('@/modules/advanced-shipping-for-shop/lib/context', () => ({
  getResolveContext: vi.fn(async (now: Date) => ({ now, timezone: 'Europe/London', holidays: new Set<string>() })),
}))
vi.mock('@/modules/advanced-shipping-for-shop/lib/db/settings', () => ({ getSettingsCached: vi.fn(async () => ({})) }))
vi.mock('@/modules/advanced-shipping-for-shop/lib/estimate', () => ({
  computeEstimate: vi.fn(),
  effectiveShipDays: vi.fn(() => [1, 2, 3, 4, 5]),
}))
vi.mock('@/modules/advanced-shipping-for-shop/lib/resolve', () => ({ findTierOption: vi.fn() }))

import { restateDeliveryForPayment } from '@/modules/advanced-shipping-for-shop/lib/order-payment-state'
import { DELIVERY_META_KEY, type DeliveryLineState } from '@/modules/advanced-shipping-for-shop/lib/deferred-delivery'
import type { ShpOrder, ShpOrderItem } from '@/modules/shop/lib/types'

const STATE: DeliveryLineState = {
  tierKey: 'installation',
  tierText: 'Installation',
  leadDays: 3,
  targetDate: '2026-11-13',
  isPreOrder: false,
}

// The line as it was quoted at checkout: field and batch both on the 13th.
const ITEM = {
  id: 'i1',
  productId: 'p1',
  lineMeta: {
    fields: [{ label: 'Delivery', value: 'Installation - by Friday 13th of November' }],
    batch: {
      id: '2026-11-13', sort: '2026-11-13', heading: 'Arrives by Friday 13th of November',
      uniformHeading: 'Installation - by Friday 13th of November', detail: 'Installation', fieldLabel: 'Delivery',
    },
    data: { [DELIVERY_META_KEY]: STATE },
  },
} as unknown as ShpOrderItem

beforeEach(() => vi.clearAllMocks())

describe('restateDeliveryForPayment', () => {
  it('re-dates the batch with the field when the money lands', async () => {
    // Paid on Wednesday the 11th: three working days on is Monday the 16th.
    const order = { paymentStatus: 'PAID', paidAt: new Date('2026-11-11T10:00:00Z'), paymentMethod: 'bank' } as ShpOrder
    const result = await restateDeliveryForPayment({ order, items: [ITEM] })
    const line = result!.items![0]!
    const field = line.fields[0]!.value
    expect(line.batch).toBeTruthy()
    expect(line.batch!.uniformHeading).toBe(field)
    expect(line.batch!.id).toBe((line.data![DELIVERY_META_KEY] as DeliveryLineState).paidTargetDate)
    expect(line.batch!.sort).toBe(line.batch!.id)
    expect(line.batch!.id).not.toBe('2026-11-13')
    expect(line.batch!.heading).toMatch(/^Arrives by /)
  })

  it('keeps a service’s estimated wording on the re-dated batch', async () => {
    const estimatedItem = {
      ...ITEM,
      lineMeta: { ...ITEM.lineMeta!, data: { [DELIVERY_META_KEY]: { ...STATE, estimatedDates: true } } },
    } as ShpOrderItem
    const order = { paymentStatus: 'PAID', paidAt: new Date('2026-11-11T10:00:00Z'), paymentMethod: 'bank' } as ShpOrder
    const line = (await restateDeliveryForPayment({ order, items: [estimatedItem] }))!.items![0]!
    expect(line.batch!.estimated).toBe(true)
    expect(line.batch!.heading).toMatch(/^Estimated by /)
    expect(line.batch!.uniformHeading).toBe(line.fields[0]!.value)
  })

  it('buckets an unpaid line by its lead time, not the quoted date', async () => {
    const order = { paymentStatus: 'PENDING', paidAt: null, paymentMethod: 'bank' } as ShpOrder
    const line = (await restateDeliveryForPayment({ order, items: [ITEM] }))!.items![0]!
    expect(line.batch!.id).toBe('lead:3')
    expect(line.batch!.uniformHeading).toBe(line.fields[0]!.value)
    expect(line.batch!.heading).not.toContain('November')
  })
})
