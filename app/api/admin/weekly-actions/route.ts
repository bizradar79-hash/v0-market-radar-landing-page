export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Admin: view / edit / add a client's weekly actions ("מה לעשות השבוע").
// GET  ?company_id=…                 → { actions, fetchedAt }
// POST { company_id, actions: [...] } → replaces weekly_actions.actions with the
// admin's list (whitelisted fields only), in the admin's ORDER (adminOrdered).
// Actions with keep=true survive the next AI regeneration (see
// generate-weekly-actions); others are replaced by next week's generation.

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServerClient } from '@supabase/ssr'

function adminDb() {
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    cookies: { getAll: () => [], setAll: () => {} },
  })
}

async function requireAdmin(): Promise<NextResponse | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: role } = await supabase.from('user_roles').select('is_admin').eq('user_id', user.id).maybeSingle()
  if (!role?.is_admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return null
}

const ACTION_CATEGORIES = ['SEO', 'תוכן', 'מתחרים', 'ליד', 'כנס', 'מכרז', 'שיווק', 'טרנד', 'חדשות', 'אחר']
const PRIORITIES = ['גבוהה', 'בינונית', 'נמוכה']
const str = (v: any, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const httpUrl = (v: any) => (typeof v === 'string' && /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(v.trim()) ? v.trim() : '')

/** Whitelist + normalize one action from the admin form. Unknown keys from the
 *  stored AI action (steps, signals, effort…) are carried over untouched. */
function sanitize(a: any, i: number, prev: Map<string, any>) {
  const base = prev.get(String(a?.id)) || {}
  const title = str(a?.title, 200)
  if (!title) return null
  const manual = !!a?.manual || !base.id
  return {
    ...base,
    id: String(a?.id || base.id || `m-${Date.now()}-${i}`),
    title,
    summary: str(a?.summary, 600),
    category: ACTION_CATEGORIES.includes(a?.category) ? a.category : (base.category || 'אחר'),
    priority: PRIORITIES.includes(a?.priority) ? a.priority : (base.priority || 'בינונית'),
    url: httpUrl(a?.url) || undefined,
    urlLabel: str(a?.urlLabel, 40) || undefined,
    manual,
    edited: !manual ? true : undefined,
    keep: !!a?.keep,
    signals: Array.isArray(base.signals) ? base.signals : [],
  }
}

export async function GET(request: Request) {
  const denied = await requireAdmin(); if (denied) return denied
  const companyId = new URL(request.url).searchParams.get('company_id')
  if (!companyId) return NextResponse.json({ error: 'Missing company_id' }, { status: 400 })
  const { data, error } = await adminDb().from('companies').select('weekly_actions').eq('id', companyId).maybeSingle()
  if (error || !data) return NextResponse.json({ error: 'Company not found' }, { status: 404 })
  const wa: any = data.weekly_actions || {}
  return NextResponse.json({ success: true, actions: Array.isArray(wa.actions) ? wa.actions : [], fetchedAt: wa.fetchedAt || null, categories: ACTION_CATEGORIES })
}

export async function POST(request: Request) {
  const denied = await requireAdmin(); if (denied) return denied
  const body = await request.json().catch(() => ({}))
  const companyId = body?.company_id
  if (!companyId || !Array.isArray(body?.actions)) return NextResponse.json({ error: 'Missing company_id/actions' }, { status: 400 })
  if (body.actions.length > 20) return NextResponse.json({ error: 'Too many actions (max 20)' }, { status: 400 })

  const db = adminDb()
  const { data, error } = await db.from('companies').select('weekly_actions').eq('id', companyId).maybeSingle()
  if (error || !data) return NextResponse.json({ error: 'Company not found' }, { status: 404 })
  const wa: any = data.weekly_actions || {}
  const prev = new Map<string, any>((Array.isArray(wa.actions) ? wa.actions : []).map((a: any) => [String(a?.id), a]))

  const actions = body.actions.map((a: any, i: number) => sanitize(a, i, prev)).filter(Boolean)
  const payload = { ...wa, fetchedAt: wa.fetchedAt || new Date().toISOString(), actions, adminOrdered: true, adminEditedAt: new Date().toISOString() }
  const { error: saveErr } = await db.from('companies').update({ weekly_actions: payload } as any).eq('id', companyId)
  if (saveErr) return NextResponse.json({ error: saveErr.message }, { status: 500 })
  return NextResponse.json({ success: true, actions })
}
