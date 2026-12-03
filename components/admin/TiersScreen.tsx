'use client'

import { useCallback, useEffect, useState } from 'react'
import { useAdminConfirm } from '@/components/admin/useAdminConfirm'
import type { ScopeType, ServiceTier, TierScopeConfig } from '@/modules/advanced-shipping-for-shop/lib/types'
import { ScopePicker, scopeRefLabel, type ScopeOptions } from '@/modules/advanced-shipping-for-shop/components/admin/scope-picker'

const card = { border: '1px solid var(--color-border)', borderRadius: 12, background: 'var(--color-surface)', marginBottom: '1.25rem', overflow: 'hidden' } as const
const cardPad = { padding: '1rem 1.25rem' } as const
const field = { display: 'flex', flexDirection: 'column' as const, gap: '0.25rem', fontSize: '0.8125rem' }
const legend = { fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase' as const, letterSpacing: '0.04em', color: 'var(--color-text-secondary)', margin: '0 0 0.5rem' }
const help = { color: 'var(--color-text-secondary)', fontSize: '0.8125rem', margin: '0.375rem 0 0', lineHeight: 1.45 }
const num = { width: '5rem' }
const EMPTY_OPTIONS: ScopeOptions = { suppliers: [], categories: [], rangeValues: [] }

const pill = {
  fontSize: '0.75rem', padding: '0.15rem 0.5rem', borderRadius: 999,
  border: '1px solid var(--color-border)', background: 'var(--color-surface-raised)',
  color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' as const,
} as const
const pillAccent = {
  ...pill, border: '1px solid var(--color-primary)', color: 'var(--color-primary)',
  background: 'transparent',
} as const

type NewTier = { label: string; description: string; transitDays: number; minLeadDays: number | null }
const NEW_TIER: NewTier = { label: '', description: '', transitDays: 2, minLeadDays: null }

// Turn a service's timing into plain-English chips a shop owner can read at a
// glance.
function timingChips(t: { transitDays: number; minLeadDays: number | null }): string[] {
  const days = (n: number) => `${n} working day${n === 1 ? '' : 's'}`
  const chips: string[] = [t.transitDays === 0 ? 'Delivered on the dispatch day' : `${days(t.transitDays)} to deliver`]
  if (t.minLeadDays != null) chips.push(`Never sooner than ${days(t.minLeadDays)}`)
  return chips
}

// Chips for a price row's timing overrides - only the fields it actually
// overrides, so an all-null row shows nothing.
function overrideChips(c: TierScopeConfig): string[] {
  const days = (n: number) => `${n} working day${n === 1 ? '' : 's'}`
  const chips: string[] = []
  if (c.transitDays != null) chips.push(`${days(c.transitDays)} to deliver here`)
  if (c.minLeadDays != null) chips.push(c.minLeadDays === 0 ? 'No minimum here' : `Never sooner than ${days(c.minLeadDays)} here`)
  return chips
}

export function TiersScreen() {
  const [tiers, setTiers] = useState<ServiceTier[]>([])
  const [config, setConfig] = useState<TierScopeConfig[]>([])
  const [options, setOptions] = useState<ScopeOptions>(EMPTY_OPTIONS)
  const [newTier, setNewTier] = useState<NewTier>(NEW_TIER)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const [tRes, cRes, oRes] = await Promise.all([
        fetch('/api/m/advanced-shipping-for-shop/admin/tiers'),
        fetch('/api/m/advanced-shipping-for-shop/admin/tier-config'),
        fetch('/api/m/advanced-shipping-for-shop/admin/options'),
      ])
      if (tRes.ok) setTiers((await tRes.json()).tiers ?? [])
      if (cRes.ok) setConfig((await cRes.json()).config ?? [])
      if (oRes.ok) {
        const o = await oRes.json()
        setOptions({ suppliers: o.suppliers ?? [], categories: o.categories ?? [], rangeValues: o.rangeValues ?? [] })
      }
    } catch {
      setError('Could not load delivery services.')
    }
  }, [])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- delegating to an async loader; every setState runs after an await
  useEffect(() => { void load() }, [load])

  async function send(url: string, method: string, body?: unknown) {
    setBusy(true); setError(null)
    try {
      const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
      if (!res.ok) { const d = await res.json().catch(() => ({})); setError(d.error ?? 'Something went wrong.'); return false }
      await load(); return true
    } catch { setError('Something went wrong.'); return false } finally { setBusy(false) }
  }

  // Move a service one place up or down. The whole running order goes to the
  // server, not the pair that swapped - see reorderTiers. Shown moved straight
  // away so the list does not lurch about while the request is in flight, and
  // put back from the database if the write fails.
  async function moveTier(index: number, delta: number) {
    const target = index + delta
    if (target < 0 || target >= tiers.length) return
    const next = [...tiers]
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    setTiers(next)
    const ok = await send('/api/m/advanced-shipping-for-shop/admin/tiers/reorder', 'POST', { ids: next.map((t) => t.id) })
    if (!ok) void load()
  }

  async function addTier() {
    if (!newTier.label.trim()) { setError('Give the service a name.'); return }
    if (await send('/api/m/advanced-shipping-for-shop/admin/tiers', 'POST', { ...newTier, description: newTier.description.trim() || null })) {
      setNewTier(NEW_TIER); setAdding(false)
    }
  }

  return (
    <div>
      {error && <div className="alert alert-danger" role="alert">{error}</div>}

      <p style={{ color: 'var(--color-text-secondary)', margin: '0 0 1.25rem', fontSize: '0.875rem', lineHeight: 1.5, maxWidth: '46rem' }}>
        Delivery services are the options a shopper picks for each item in their basket, such as
        <em> Standard delivery</em> or <em>Full installation</em>. Each service says how many working
        days it takes after dispatch (dispatch timing itself lives in Delivery settings) and what it
        costs - and where a price applies is also where the service is offered at all. Set one up
        below, then say what it costs and where.
      </p>

      {/* Add a service - tucked behind a button so the list stays the star of the show */}
      <section style={{ ...card, borderStyle: adding ? 'solid' : 'dashed' }}>
        {!adding ? (
          <button
            type="button"
            onClick={() => { setError(null); setAdding(true) }}
            style={{ ...cardPad, width: '100%', textAlign: 'left', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-primary)', fontSize: '0.9375rem', fontWeight: 600 }}
          >
            + Add a delivery service
          </button>
        ) : (
          <div style={cardPad}>
            <h2 style={{ fontSize: '0.9375rem', margin: '0 0 1rem' }}>New delivery service</h2>

            <fieldset style={{ border: 'none', padding: 0, margin: '0 0 1.25rem', minInlineSize: 'auto' }}>
              <legend style={legend}>What it&rsquo;s called</legend>
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <label style={{ ...field, flex: '2 1 14rem' }}>Service name
                  <input className="form-control" value={newTier.label} placeholder="e.g. Full installation" onChange={(e) => setNewTier({ ...newTier, label: e.target.value })} />
                </label>
              </div>
              <label style={{ ...field, marginTop: '0.75rem' }}>Description <span style={{ fontWeight: 400, color: 'var(--color-text-secondary)' }}>(optional, shown to shoppers)</span>
                <textarea
                  className="form-control"
                  rows={2}
                  value={newTier.description}
                  placeholder="e.g. Delivered to the room of your choice, assembled, packaging taken away."
                  onChange={(e) => setNewTier({ ...newTier, description: e.target.value })}
                />
              </label>
            </fieldset>

            <fieldset style={{ border: 'none', padding: 0, margin: 0, minInlineSize: 'auto' }}>
              <legend style={legend}>How long it takes</legend>
              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                <label style={field}>Working days to deliver
                  <input className="form-control" style={num} type="number" min={0} value={newTier.transitDays} onChange={(e) => setNewTier({ ...newTier, transitDays: Number(e.target.value) })} />
                </label>
                <label style={field}>Never sooner than
                  <input className="form-control" style={num} type="number" min={0} value={newTier.minLeadDays ?? ''} placeholder="—" onChange={(e) => setNewTier({ ...newTier, minLeadDays: e.target.value === '' ? null : Number(e.target.value) })} />
                </label>
              </div>
              <p style={help}>Working days from dispatch to the shopper&rsquo;s door. Dispatch itself (cut-off time, days to pick and pack) is set once for the whole shop in Delivery settings. &ldquo;Never sooner than&rdquo; sets a floor in working days for services that need booking, like installation. You can give the service a different delivery time for one shipping attribute or category when you add its price below.</p>
            </fieldset>

            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1.25rem' }}>
              <button type="button" className="btn btn-primary" onClick={addTier} disabled={busy}>Add service</button>
              <button type="button" className="btn btn-secondary" onClick={() => { setNewTier(NEW_TIER); setAdding(false); setError(null) }} disabled={busy}>Cancel</button>
            </div>
          </div>
        )}
      </section>

      {tiers.length === 0 && (
        <p style={{ color: 'var(--color-text-secondary)', textAlign: 'center', padding: '2rem 1rem' }}>
          No delivery services yet. Add your first one above to start offering delivery choices at checkout.
        </p>
      )}
      {tiers.length > 1 && (
        <p style={{ ...help, margin: '0 0 0.75rem' }}>
          The order below is the order a shopper sees the services in on every product. It
          also settles what a product starts on where your default service (set in Delivery
          settings) is not offered: the highest one that is. Use the arrows to move a service.
        </p>
      )}
      {tiers.map((tier, i) => (
        <TierCard
          key={tier.id}
          tier={tier}
          config={config.filter((c) => c.tierId === tier.id)}
          options={options}
          busy={busy}
          send={send}
          canMoveUp={i > 0}
          canMoveDown={i < tiers.length - 1}
          onMove={(delta) => void moveTier(i, delta)}
        />
      ))}
    </div>
  )
}

// What a price row makes: sales less cost, in pounds and as a share of the sales
// price. A row selling below cost is shown in the danger colour, because a
// delivery service that loses money on every order is worth noticing.
function MarginText({ cost, sale }: { cost: number; sale: number }) {
  const margin = Math.round(((sale || 0) - (cost || 0)) * 100) / 100
  const percent = sale > 0 ? Math.round((margin / sale) * 100) : null
  const loss = margin < 0
  return (
    <span style={{ color: loss ? 'var(--color-danger)' : 'var(--color-text-secondary)', fontWeight: loss ? 600 : undefined }}>
      {loss ? '-' : ''}£{Math.abs(margin).toFixed(2)}{percent != null ? ` (${percent}%)` : ''}
    </span>
  )
}

// One price row: reads as a plain line until you hit Edit, then unfolds into the
// same fields the "add a price" box has, minus where it applies - moving a price
// somewhere else is a remove and an add, because the scope is the row's identity.
function PriceRow({
  config: c, options, busy, send,
}: {
  config: TierScopeConfig
  options: ScopeOptions
  busy: boolean
  send: (url: string, method: string, body?: unknown) => Promise<boolean>
}) {
  const asDraft = () => ({
    price: Number(c.price),
    costPrice: Number(c.costPrice),
    available: c.available,
    transitDays: c.transitDays,
    minLeadDays: c.minLeadDays,
  })
  const hasTiming = c.transitDays != null || c.minLeadDays != null
  const [askConfirm, confirmNode] = useAdminConfirm()

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(asDraft)
  const [customTiming, setCustomTiming] = useState(hasTiming)

  const url = `/api/m/advanced-shipping-for-shop/admin/tier-config/${c.id}`
  const chips = overrideChips(c)

  function startEditing() {
    setDraft(asDraft())
    setCustomTiming(hasTiming)
    setEditing(true)
  }

  async function save() {
    const ok = await send(url, 'PATCH', {
      price: draft.price,
      costPrice: draft.costPrice,
      available: draft.available,
      transitDays: customTiming ? draft.transitDays : null,
      minLeadDays: customTiming ? draft.minLeadDays : null,
    })
    if (ok) setEditing(false)
  }

  if (!editing) {
    return (
      <tr style={{ borderTop: '1px solid var(--color-border)' }}>
        <td style={{ padding: '0.5rem 0.75rem' }}>
          {confirmNode}
          {scopeRefLabel(c.scopeType, c.scopeRef, options)}
          {chips.length > 0 && (
            <span style={{ display: 'inline-flex', gap: '0.25rem', flexWrap: 'wrap', marginLeft: '0.5rem', verticalAlign: 'middle' }}>
              {chips.map((chip, i) => (<span key={i} style={pillAccent}>{chip}</span>))}
            </span>
          )}
        </td>
        {c.available ? (
          <>
            <td style={{ padding: '0.5rem 0.75rem' }}>£{c.costPrice}</td>
            <td style={{ padding: '0.5rem 0.75rem' }}>£{c.price}</td>
            <td style={{ padding: '0.5rem 0.75rem' }}><MarginText cost={Number(c.costPrice)} sale={Number(c.price)} /></td>
          </>
        ) : (
          <td colSpan={3} style={{ padding: '0.5rem 0.75rem', color: 'var(--color-text-secondary)' }}>Not available</td>
        )}
        <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={startEditing}>Edit</button>
          {' '}
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={async () => { if (await askConfirm({ title: `Remove the price for ${scopeRefLabel(c.scopeType, c.scopeRef, options)}?`, message: 'The service falls back to its default price for that scope.', confirmLabel: 'Remove' })) void send(url, 'DELETE') }}>Remove</button>
        </td>
      </tr>
    )
  }

  return (
    <tr style={{ borderTop: '1px solid var(--color-border)' }}>
      <td colSpan={5} style={{ padding: '0.75rem', background: 'var(--color-surface)' }}>
        <p style={{ margin: '0 0 0.625rem', fontSize: '0.8125rem' }}>
          Editing the price for <strong>{scopeRefLabel(c.scopeType, c.scopeRef, options)}</strong>
          <span style={{ color: 'var(--color-text-secondary)' }}> - to move it somewhere else, remove it and add a new one.</span>
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={field}>Cost price (£)
            <input className="form-control" style={{ width: '6rem' }} type="number" min={0} step="0.01" value={draft.costPrice} onChange={(e) => setDraft({ ...draft, costPrice: Number(e.target.value) })} />
          </label>
          <label style={field}>Sales price (£)
            <input className="form-control" style={{ width: '6rem' }} type="number" min={0} step="0.01" value={draft.price} onChange={(e) => setDraft({ ...draft, price: Number(e.target.value) })} />
          </label>
          <span style={{ fontSize: '0.8125rem', paddingBottom: '0.5rem' }}>Margin <MarginText cost={draft.costPrice} sale={draft.price} /></span>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', paddingBottom: '0.5rem' }}>
            <input type="checkbox" checked={draft.available} onChange={(e) => setDraft({ ...draft, available: e.target.checked })} /> Available here
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', paddingBottom: '0.5rem' }} title="Give this service different timing where this price applies, instead of its usual timing.">
            <input
              type="checkbox"
              checked={customTiming}
              onChange={(e) => {
                setCustomTiming(e.target.checked)
                if (!e.target.checked) setDraft({ ...draft, transitDays: null, minLeadDays: null })
              }}
            /> Different timing here
          </label>
          {customTiming && (
            <div style={{ flexBasis: '100%', display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={field}>Working days to deliver
                <input className="form-control" style={num} type="number" min={0} placeholder="—" value={draft.transitDays ?? ''} onChange={(e) => setDraft({ ...draft, transitDays: e.target.value === '' ? null : Number(e.target.value) })} />
              </label>
              <label style={field}>Never sooner than
                <input className="form-control" style={num} type="number" min={0} placeholder="—" value={draft.minLeadDays ?? ''} onChange={(e) => setDraft({ ...draft, minLeadDays: e.target.value === '' ? null : Number(e.target.value) })} />
              </label>
              <p style={{ ...help, flexBasis: '100%', margin: 0 }}>Only fill in what should differ - anything left blank keeps the service&rsquo;s usual timing. Set &ldquo;Never sooner than&rdquo; to 0 to lift the service&rsquo;s minimum here.</p>
            </div>
          )}
          <div style={{ flexBasis: '100%', display: 'flex', gap: '0.5rem', marginTop: '0.25rem' }}>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void save()}>Save price</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      </td>
    </tr>
  )
}

function TierCard({
  tier, config, options, busy, send, canMoveUp, canMoveDown, onMove,
}: {
  tier: ServiceTier
  config: TierScopeConfig[]
  options: ScopeOptions
  busy: boolean
  send: (url: string, method: string, body?: unknown) => Promise<boolean>
  canMoveUp: boolean
  canMoveDown: boolean
  onMove: (delta: number) => void
}) {
  const [open, setOpen] = useState(false)
  const [askConfirm, confirmNode] = useAdminConfirm()
  const [draft, setDraft] = useState({ label: tier.label, description: tier.description ?? '', transitDays: tier.transitDays, minLeadDays: tier.minLeadDays, estimatedDates: tier.estimatedDates })
  const [priceScope, setPriceScope] = useState<{
    scopeType: ScopeType; scopeRef: string | null; price: number; costPrice: number; available: boolean
    transitDays: number | null; minLeadDays: number | null
  }>({ scopeType: 'DEFAULT', scopeRef: null, price: 0, costPrice: 0, available: true, transitDays: null, minLeadDays: null })
  // Reveals the per-scope timing inputs; closing it clears them back to
  // "inherit the service's timing" so nothing is sent by accident.
  const [customTiming, setCustomTiming] = useState(false)

  const base = `/api/m/advanced-shipping-for-shop/admin/tiers/${tier.id}`
  const chips = timingChips(tier)
  const priceSummary = config.length === 0 ? 'No prices set yet' : `${config.length} price${config.length === 1 ? '' : 's'} set`

  return (
    <section style={card}>
      {confirmNode}
      {/* Header: everything a shop owner needs to recognise the service at a glance */}
      <div style={{ ...cardPad, display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 16rem', minWidth: 0 }}>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.375rem' }}>
            <strong style={{ fontSize: '0.9375rem' }}>{tier.label}</strong>
          </div>
          {tier.description && (
            <p style={{ margin: '0 0 0.375rem', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>{tier.description}</p>
          )}
          <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
            {chips.map((c, i) => (<span key={i} style={pillAccent}>{c}</span>))}
            {tier.estimatedDates && <span style={pill}>Dates shown as estimates</span>}
            <span style={pill}>{priceSummary}</span>
          </div>
        </div>
        {(canMoveUp || canMoveDown) && (
          <div style={{ display: 'flex', gap: '0.25rem' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy || !canMoveUp}
              onClick={() => onMove(-1)}
              aria-label={`Move ${tier.label} up`}
              title="Move up"
            >
              ↑
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy || !canMoveDown}
              onClick={() => onMove(1)}
              aria-label={`Move ${tier.label} down`}
              title="Move down"
            >
              ↓
            </button>
          </div>
        )}
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Done' : 'Edit'}
        </button>
      </div>

      {open && (
        <div style={{ ...cardPad, borderTop: '1px solid var(--color-border)', background: 'var(--color-surface-raised)' }}>
          {/* Name + timing */}
          <fieldset style={{ border: 'none', padding: 0, margin: '0 0 1.25rem', minInlineSize: 'auto' }}>
            <legend style={legend}>Name &amp; timing</legend>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ ...field, flex: '1 1 14rem' }}>Service name
                <input className="form-control" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
              </label>
            </div>
            <label style={{ ...field, marginTop: '0.75rem' }}>Description <span style={{ fontWeight: 400, color: 'var(--color-text-secondary)' }}>(optional, shown to shoppers)</span>
              <textarea
                className="form-control"
                rows={2}
                value={draft.description}
                placeholder="e.g. Delivered to the room of your choice, assembled, packaging taken away."
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </label>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
              <label style={field}>Working days to deliver
                <input className="form-control" style={num} type="number" min={0} value={draft.transitDays} onChange={(e) => setDraft({ ...draft, transitDays: Number(e.target.value) })} />
              </label>
              <label style={field}>Never sooner than
                <input className="form-control" style={num} type="number" min={0} value={draft.minLeadDays ?? ''} placeholder="—" onChange={(e) => setDraft({ ...draft, minLeadDays: e.target.value === '' ? null : Number(e.target.value) })} />
              </label>
            </div>
            <p style={help}>Working days from dispatch to the door. A price row below can give this service a different delivery time for just that shipping attribute or category.</p>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', marginTop: '0.75rem' }}>
              <input type="checkbox" checked={draft.estimatedDates} onChange={(e) => setDraft({ ...draft, estimatedDates: e.target.checked })} /> Show dates as estimates
            </label>
            <p style={help}>Shoppers see &ldquo;Estimated by Friday&rdquo; for this service instead of &ldquo;Arrives by Friday&rdquo;, on the product page, in the basket, at checkout and on the order. For a service whose day is a forecast rather than a booking.</p>
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.875rem' }}>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => send(base, 'PATCH', { label: draft.label, description: draft.description.trim() || null, transitDays: draft.transitDays, minLeadDays: draft.minLeadDays, estimatedDates: draft.estimatedDates })}>Save changes</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={async () => { if (await askConfirm({ title: `Delete the "${tier.label}" service?`, message: 'Its prices go with it.' })) void send(base, 'DELETE') }}>Delete service</button>
            </div>
          </fieldset>

          {/* Prices */}
          <fieldset style={{ border: 'none', padding: 0, margin: 0, minInlineSize: 'auto' }}>
            <legend style={legend}>Prices &amp; where it&rsquo;s offered</legend>
            <p style={{ ...help, marginTop: 0, marginBottom: '0.75rem' }}>
              A service is offered wherever it has a price row, and the most specific one wins: a
              shipping-attribute price beats a category price, which beats a supplier price, which beats the everywhere
              price. No rows anywhere means the service is never offered. The cost price is what you pay for the
              service and goes on purchase orders; the sales price is what the customer is charged.
            </p>

            {config.length === 0 ? (
              <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', margin: '0 0 0.75rem' }}>Not offered anywhere yet - add a price below to make this service available.</p>
            ) : (
              <div style={{ border: '1px solid var(--color-border)', borderRadius: 8, overflow: 'hidden', marginBottom: '0.875rem' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: 'var(--color-text-secondary)', background: 'var(--color-surface)' }}>
                      <th style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>Applies to</th>
                      <th style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>Cost price</th>
                      <th style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>Sales price</th>
                      <th style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>Margin</th>
                      <th style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }} aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {config.map((c) => (
                      <PriceRow key={c.id} config={c} options={options} busy={busy} send={send} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div style={{ border: '1px dashed var(--color-border)', borderRadius: 8, padding: '0.875rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ ...field, flex: '1 1 16rem' }}>Applies to
                <ScopePicker
                  scopeType={priceScope.scopeType}
                  scopeRef={priceScope.scopeRef}
                  options={options}
                  allowRange
                  onChange={(scopeType, scopeRef) => setPriceScope({ ...priceScope, scopeType, scopeRef })}
                />
              </label>
              <label style={field}>Cost price (£)
                <input className="form-control" style={{ width: '6rem' }} type="number" min={0} step="0.01" value={priceScope.costPrice} onChange={(e) => setPriceScope({ ...priceScope, costPrice: Number(e.target.value) })} />
              </label>
              <label style={field}>Sales price (£)
                <input className="form-control" style={{ width: '6rem' }} type="number" min={0} step="0.01" value={priceScope.price} onChange={(e) => setPriceScope({ ...priceScope, price: Number(e.target.value) })} />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', paddingBottom: '0.5rem' }}>
                <input type="checkbox" checked={priceScope.available} onChange={(e) => setPriceScope({ ...priceScope, available: e.target.checked })} /> Available here
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', paddingBottom: '0.5rem' }} title="Give this service different timing where this price applies, instead of its usual timing.">
                <input
                  type="checkbox"
                  checked={customTiming}
                  onChange={(e) => {
                    setCustomTiming(e.target.checked)
                    if (!e.target.checked) setPriceScope({ ...priceScope, transitDays: null, minLeadDays: null })
                  }}
                /> Different timing here
              </label>
              {customTiming && (
                <div style={{ flexBasis: '100%', display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <label style={field}>Working days to deliver
                    <input className="form-control" style={num} type="number" min={0} placeholder="—" value={priceScope.transitDays ?? ''} onChange={(e) => setPriceScope({ ...priceScope, transitDays: e.target.value === '' ? null : Number(e.target.value) })} />
                  </label>
                  <label style={field}>Never sooner than
                    <input className="form-control" style={num} type="number" min={0} placeholder="—" value={priceScope.minLeadDays ?? ''} onChange={(e) => setPriceScope({ ...priceScope, minLeadDays: e.target.value === '' ? null : Number(e.target.value) })} />
                  </label>
                  <p style={{ ...help, flexBasis: '100%', margin: 0 }}>Only fill in what should differ - anything left blank keeps the service&rsquo;s usual timing. Set &ldquo;Never sooner than&rdquo; to 0 to lift the service&rsquo;s minimum here.</p>
                </div>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => send('/api/m/advanced-shipping-for-shop/admin/tier-config', 'POST', { tierId: tier.id, ...priceScope })}
              >
                Add price
              </button>
            </div>
          </fieldset>
        </div>
      )}
    </section>
  )
}
