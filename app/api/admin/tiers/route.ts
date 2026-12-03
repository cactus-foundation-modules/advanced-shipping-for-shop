// GET/POST /api/m/advanced-shipping-for-shop/admin/tiers
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireShopUser } from '@/modules/shop/lib/access'
import { slugify } from '@/modules/shop/lib/slug'
import { listTiers, createTier } from '@/modules/advanced-shipping-for-shop/lib/db/tiers'

export const TierBody = z.object({
  key: z.string().min(1).max(60).optional(),
  label: z.string().min(1).max(80),
  description: z.string().max(500).nullable().optional(),
  position: z.number().int().optional(),
  transitDays: z.number().int().min(0).max(365),
  minLeadDays: z.number().int().min(0).max(365).nullable(),
  estimatedDates: z.boolean().optional(),
})

export async function GET() {
  const gate = await requireShopUser('shop.manage')
  if (gate.error) return gate.error
  return NextResponse.json({ tiers: await listTiers() })
}

export async function POST(request: NextRequest) {
  const gate = await requireShopUser('shop.manage')
  if (gate.error) return gate.error
  const parsed = TierBody.safeParse(await request.json())
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid service' }, { status: 400 })
  const key = parsed.data.key?.trim() || slugify(parsed.data.label)
  // An empty description box means "no description", never an empty string.
  const description = parsed.data.description?.trim() || null
  const tier = await createTier({ ...parsed.data, description, key })
  return NextResponse.json({ tier })
}
