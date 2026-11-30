'use client'

// Admin editor for a client's weekly actions ("מה לעשות השבוע"): edit the AI
// actions, add manual ones, reorder, delete. Saved order is the order the
// client sees in the report. "keep" = survives the next AI regeneration.

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ArrowDown, ArrowUp, Loader2, Plus, Save, Trash2 } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'

type Action = {
  id?: string
  title: string
  summary?: string
  category?: string
  priority?: string
  url?: string
  urlLabel?: string
  manual?: boolean
  edited?: boolean
  keep?: boolean
}

const PRIORITIES = ['גבוהה', 'בינונית', 'נמוכה']
const selectCls = 'h-8 rounded-md border border-input bg-background px-2 text-xs'

export default function WeeklyActionsEditor({ companyId }: { companyId: string }) {
  const { toast } = useToast()
  const [actions, setActions] = useState<Action[]>([])
  const [categories, setCategories] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!companyId) return
    setLoading(true)
    fetch(`/api/admin/weekly-actions?company_id=${companyId}`)
      .then((r) => r.json())
      .then((d) => {
        setActions(Array.isArray(d.actions) ? d.actions : [])
        setCategories(Array.isArray(d.categories) ? d.categories : [])
        setDirty(false)
      })
      .catch(() => toast({ title: 'שגיאה בטעינת ההמלצות', variant: 'destructive' }))
      .finally(() => setLoading(false))
  }, [companyId, toast])

  const update = (i: number, patch: Partial<Action>) => {
    setActions((xs) => xs.map((a, j) => (j === i ? { ...a, ...patch } : a)))
    setDirty(true)
  }
  const move = (i: number, d: -1 | 1) => {
    setActions((xs) => {
      const j = i + d
      if (j < 0 || j >= xs.length) return xs
      const c = xs.slice(); [c[i], c[j]] = [c[j], c[i]]; return c
    })
    setDirty(true)
  }
  const remove = (i: number) => {
    if (!confirm('למחוק את ההמלצה?')) return
    setActions((xs) => xs.filter((_, j) => j !== i)); setDirty(true)
  }
  const add = () => {
    setActions((xs) => [{ title: '', summary: '', category: 'אחר', priority: 'גבוהה', manual: true, keep: true }, ...xs])
    setDirty(true)
  }

  const save = async () => {
    const empty = actions.findIndex((a) => !a.title?.trim())
    if (empty !== -1) { toast({ title: `להמלצה מס' ${empty + 1} חסרה כותרת`, variant: 'destructive' }); return }
    const badUrl = actions.findIndex((a) => a.url && !/^https?:\/\/\S+\.\S+/i.test(a.url))
    if (badUrl !== -1) { toast({ title: `קישור לא תקין בהמלצה מס' ${badUrl + 1} (צריך להתחיל ב-https://)`, variant: 'destructive' }); return }
    setSaving(true)
    try {
      const res = await fetch('/api/admin/weekly-actions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, actions }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`)
      setActions(d.actions); setDirty(false)
      toast({ title: '✅ המלצות השבוע נשמרו', description: 'הדוח של הלקוח מציג אותן בסדר הזה' })
    } catch (e: any) {
      toast({ title: 'שגיאה בשמירה', description: e?.message, variant: 'destructive' })
    } finally { setSaving(false) }
  }

  return (
    <div className="border-t pt-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">✅ המלצות השבוע</p>
          <p className="text-xs text-muted-foreground mt-1">
            עריכה, הוספה ידנית וסידור. הסדר כאן = הסדר בדוח (6 ראשונות מוצגות, השאר בהרחבה).
            "השאר בסריקה הבאה" שומר את ההמלצה גם כשהמערכת מייצרת המלצות חדשות.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={add} disabled={loading}><Plus className="h-4 w-4 ml-1" />הוסף</Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin" /></div>
      ) : actions.length === 0 ? (
        <p className="text-xs text-muted-foreground">אין המלצות — הוסף ידנית.</p>
      ) : (
        <div className="space-y-3">
          {actions.map((a, i) => (
            <div key={a.id || `new-${i}`} className="rounded-lg border p-3 space-y-2 bg-background">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold w-5">{i + 1}</span>
                <span className={`text-[10px] rounded px-1.5 py-0.5 ${a.manual ? 'bg-amber-100 text-amber-800' : a.edited ? 'bg-blue-100 text-blue-800' : 'bg-muted text-muted-foreground'}`}>
                  {a.manual ? 'ידני' : a.edited ? 'AI · נערך' : 'AI'}
                </span>
                <div className="flex-1" />
                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => move(i, 1)} disabled={i === actions.length - 1}><ArrowDown className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7 text-red-600" onClick={() => remove(i)}><Trash2 className="h-4 w-4" /></Button>
              </div>
              <Input placeholder="כותרת ההמלצה" value={a.title || ''} onChange={(e) => update(i, { title: e.target.value })} />
              <Textarea placeholder="הסבר קצר — למה ומה לעשות" rows={2} value={a.summary || ''} onChange={(e) => update(i, { summary: e.target.value })} />
              <div className="flex flex-wrap items-center gap-2">
                <select className={selectCls} value={a.category || 'אחר'} onChange={(e) => update(i, { category: e.target.value })}>
                  {[...new Set([...(categories.length ? categories : ['אחר']), a.category || 'אחר'])].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select className={selectCls} value={a.priority || 'בינונית'} onChange={(e) => update(i, { priority: e.target.value })}>
                  {PRIORITIES.map((p) => <option key={p} value={p}>עדיפות {p}</option>)}
                </select>
                <label className="flex items-center gap-1 text-xs cursor-pointer select-none">
                  <input type="checkbox" checked={!!a.keep} onChange={(e) => update(i, { keep: e.target.checked })} />
                  השאר בסריקה הבאה
                </label>
              </div>
              <div className="flex gap-2">
                <Input dir="ltr" className="text-xs" placeholder="https://… קישור למקור (אופציונלי)" value={a.url || ''} onChange={(e) => update(i, { url: e.target.value })} />
                <Input className="text-xs w-36" placeholder="טקסט הכפתור" value={a.urlLabel || ''} onChange={(e) => update(i, { urlLabel: e.target.value })} />
              </div>
            </div>
          ))}
        </div>
      )}

      <Button size="sm" onClick={save} disabled={saving || loading || !dirty} className="w-full">
        {saving ? <Loader2 className="h-4 w-4 animate-spin ml-2" /> : <Save className="h-4 w-4 ml-2" />}
        שמור המלצות השבוע
      </Button>
    </div>
  )
}
