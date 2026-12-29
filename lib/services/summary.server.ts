import 'server-only'
import { getPushAdminClient, sendPushToUser } from '@/lib/services/push.server'

type Kind = 'weekly' | 'monthly'
type Tx = { id:string; direction:string; amount:number|string; currency:string|null; category_id:string|null; occurred_at:string; shared_group_id:string|null }
type Cat = { id:string; name:string; parent_id:string|null; expense_subtype:string|null }
const defaults = {
  weekly_enabled:true, monthly_enabled:true, include_income:true, include_expenses:true,
  include_net:true, include_categories:true, include_subcategories:true, include_shared:true,
  include_transfers:true, include_loans:true, include_comparison:true,
}
function keyDate(date:Date) {
  const p = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date)
  const v=(k:string)=>p.find(x=>x.type===k)?.value ?? ''
  return `${v('year')}-${v('month')}-${v('day')}`
}
function shift(day:string,n:number) { const d=new Date(day+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10) }
function period(kind:Kind) {
  const today=keyDate(new Date())
  if(kind==='weekly') {
    const dow=new Date(today+'T00:00:00Z').getUTCDay()
    const start=shift(today,-((dow+6)%7))
    return {start,end:shift(today,1),prevStart:shift(start,-7),prevEnd:start,label:'Week of '+start}
  }
  const thisMonth=today.slice(0,7)+'-01'
  const start=shift(thisMonth,-1).slice(0,7)+'-01'
  const prevStart=shift(start,-1).slice(0,7)+'-01'
  return {start,end:thisMonth,prevStart,prevEnd:start,label:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',month:'long',year:'numeric'}).format(new Date(start+'T12:00:00Z'))}
}
function totals(rows:Tx[], direction:string) {
  const out=new Map<string,number>()
  rows.filter(x=>x.direction===direction).forEach(x=>{const c=x.currency||'CAD';out.set(c,(out.get(c)||0)+Number(x.amount))})
  return out
}
function money(n:number,c:string) { try{return new Intl.NumberFormat('en-CA',{style:'currency',currency:c}).format(n)}catch{return c+' '+n.toFixed(2)} }
function format(map:Map<string,number>) { return map.size?[...map].map(([c,n])=>money(n,c)).join(' / '):'—' }
function breakdown(rows:Tx[], cats:Cat[], mode:'category'|'subcategory') {
  const byId=new Map(cats.map(c=>[c.id,c])); const sums=new Map<string,{amount:number,currency:string}>()
  for(const tx of rows.filter(x=>x.direction==='expense'&&x.category_id)) {
    const leaf=byId.get(tx.category_id!); const parent=leaf?.parent_id?byId.get(leaf.parent_id):undefined
    const label=mode==='category'?(parent?.name||leaf?.name||'Other'):(leaf?.name||'Other')
    const currency=tx.currency||'CAD'; const id=label+'|'+currency; const item=sums.get(id)||{amount:0,currency}
    item.amount+=Number(tx.amount); sums.set(id,item)
  }
  return [...sums].map(([id,x])=>({label:id.split('|')[0],...x})).sort((a,b)=>b.amount-a.amount).slice(0,3).map(x=>x.label+' '+money(x.amount,x.currency)).join(', ')||'—'
}
export async function sendFinancialSummary(kind:Kind) {
  const db=getPushAdminClient() as any, p=period(kind)
  const {data:subs,error:subErr}=await db.from('push_subscriptions').select('user_id')
  if(subErr) throw subErr
  const users: string[] = []
  for (const row of (subs ?? []) as Array<{ user_id: string }>) {
    if (typeof row.user_id === 'string' && !users.includes(row.user_id)) users.push(row.user_id)
  }
  const result={kind,recipients:users.length,sent:0,skipped:0,failed:0}
  for(const userId of users) {
    try {
      const {error:prefUpsertError}=await db.from('push_summary_preferences').upsert({user_id:userId,...defaults},{onConflict:'user_id',ignoreDuplicates:true})
      if(prefUpsertError) throw prefUpsertError
      const {data:pref,error:prefError}=await db.from('push_summary_preferences').select('*').eq('user_id',userId).single()
      if(prefError) throw prefError
      if((kind==='weekly'&&!pref.weekly_enabled)||(kind==='monthly'&&!pref.monthly_enabled)){result.skipped++;continue}
      const query=(start:string,end:string)=>db.from('transactions').select('id,direction,amount,currency,category_id,occurred_at,shared_group_id').eq('user_id',userId).gte('occurred_at',start).lt('occurred_at',end)
      const [cur,prev]=await Promise.all([query(p.start,p.end),query(p.prevStart,p.prevEnd)])
      if(cur.error) throw cur.error; if(prev.error) throw prev.error
      const rows=(cur.data||[]) as Tx[], prevRows=(prev.data||[]) as Tx[]
      const ids=[...new Set([...rows,...prevRows].map(x=>x.category_id).filter(Boolean))]
      const leafResult=ids.length?await db.from('categories').select('id,name,parent_id,expense_subtype').in('id',ids):{data:[],error:null}
      if(leafResult.error) throw leafResult.error
      const leafRows=(leafResult.data||[]) as Cat[]
      const parentIds=[...new Set(leafRows.map(x=>x.parent_id).filter(Boolean))]
      const parentResult=parentIds.length?await db.from('categories').select('id,name,parent_id,expense_subtype').in('id',parentIds):{data:[],error:null}
      if(parentResult.error) throw parentResult.error
      const cats=[...leafRows,...(parentResult.data||[])] as Cat[], lines=[p.label]
      const income=totals(rows,'income'), expense=totals(rows,'expense')
      const prevIncome=totals(prevRows,'income'), prevExpense=totals(prevRows,'expense')
      if(pref.include_income) lines.push('Income: '+format(income))
      if(pref.include_expenses) lines.push('Expenses: '+format(expense))
      if(pref.include_net) {
        const net=new Map<string,number>(); for(const c of new Set([...income.keys(),...expense.keys()])) net.set(c,(income.get(c)||0)-(expense.get(c)||0))
        lines.push('Net: '+format(net))
      }
      if(pref.include_categories) lines.push('Categories: '+breakdown(rows,cats,'category'))
      if(pref.include_subcategories) lines.push('Subcategories: '+breakdown(rows,cats,'subcategory'))
      if(pref.include_shared) {
        const map=new Map(cats.map(c=>[c.id,c]))
        const shared=rows.filter(x=>{if(x.direction!=='expense')return false;if(x.shared_group_id)return true;if(!x.category_id)return false;const leaf=map.get(x.category_id);const parent=leaf?.parent_id?map.get(leaf.parent_id):undefined;return leaf?.expense_subtype==='shared'||parent?.expense_subtype==='shared'})
        lines.push('Shared: '+format(totals(shared,'expense')))
      }
      if(pref.include_transfers) lines.push('Transfers: '+format(totals(rows,'transfer')))
      if(pref.include_loans) lines.push('Loans: '+format(totals(rows,'loan')))
      if(pref.include_comparison) {
        const delta=(a:Map<string,number>,b:Map<string,number>)=>{const keys=new Set([...a.keys(),...b.keys()]);return [...keys].map(c=>money((a.get(c)||0)-(b.get(c)||0),c)).join(' / ')||'—'}
        lines.push('vs previous: income '+delta(income,prevIncome)+'; expenses '+delta(expense,prevExpense))
      }
      const {error:claimError}=await db.from('push_summary_deliveries').insert({user_id:userId,summary_type:kind,period_start:p.start,period_end:p.end,status:'pending'})
      if(claimError?.code==='23505'){result.skipped++;continue} if(claimError) throw claimError
      try {
        const delivery=await sendPushToUser(userId,{title:kind==='weekly'?'📊 Weekly finance summary':'📅 Monthly finance summary',body:lines.join('\n').slice(0,1200),url:'/dashboard',tag:`finance-${kind}-${p.start}`})
        if(!delivery.sent) throw new Error(delivery.errors.join('; ')||'No subscribed device accepted the notification')
        const {error}=await db.from('push_summary_deliveries').update({status:'sent',sent_at:new Date().toISOString()}).eq('user_id',userId).eq('summary_type',kind).eq('period_start',p.start)
        if(error) throw error
        result.sent++
      } catch(e) {
        await db.from('push_summary_deliveries').delete().eq('user_id',userId).eq('summary_type',kind).eq('period_start',p.start)
        throw e
      }
    } catch(e) { result.failed++; console.error('[push-summary]',kind,userId,e) }
  }
  return result
}
