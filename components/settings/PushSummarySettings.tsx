'use client'

import { useEffect, useState } from 'react'

type Preferences = {
  weekly_enabled:boolean; monthly_enabled:boolean; include_income:boolean; include_expenses:boolean;
  include_net:boolean; include_categories:boolean; include_subcategories:boolean; include_shared:boolean;
  include_transfers:boolean; include_loans:boolean; include_comparison:boolean;
}
const defaults:Preferences={weekly_enabled:true,monthly_enabled:true,include_income:true,include_expenses:true,include_net:true,include_categories:true,include_subcategories:true,include_shared:true,include_transfers:true,include_loans:true,include_comparison:true}
const options:[keyof Preferences,string][]=[
  ['include_income','Income'],['include_expenses','Expenses'],['include_net','Net cash flow'],
  ['include_categories','Category breakdown'],['include_subcategories','Subcategory breakdown'],
  ['include_shared','Shared expenses'],['include_transfers','Transfers'],['include_loans','Loans and repayments'],
  ['include_comparison','Compare with previous period'],
]
export default function PushSummarySettings(){
  const [prefs,setPrefs]=useState<Preferences>(defaults)
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[message,setMessage]=useState('')
  useEffect(()=>{let active=true;fetch('/api/push/summary-preferences').then(async r=>{if(!r.ok)throw new Error('Could not load summary preferences');return r.json()}).then(data=>{if(active)setPrefs({...defaults,...data})}).catch(e=>{if(active)setMessage(e.message)}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[])
  function change(key:keyof Preferences,value:boolean){setPrefs(p=>({...p,[key]:value}));setMessage('')}
  async function save(){setSaving(true);setMessage('');try{const r=await fetch('/api/push/summary-preferences',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(prefs)});const data=await r.json();if(!r.ok)throw new Error(data.error||'Could not save preferences');setPrefs({...defaults,...data});setMessage('Summary preferences saved.')}catch(e){setMessage(e instanceof Error?e.message:'Could not save preferences')}finally{setSaving(false)}}
  const checkStyle={display:'flex',alignItems:'center',gap:10,fontSize:13,fontWeight:650,color:'var(--text)',padding:'8px 0'} as const
  return <div style={{padding:'16px 18px 18px',borderTop:'1px solid var(--border)'}}>
    <div style={{fontSize:14,fontWeight:850,color:'var(--text)'}}>Financial summaries</div>
    <div style={{fontSize:12,color:'var(--text-muted)',marginTop:4,marginBottom:12}}>Times shown in Toronto local time.</div>
    <label style={checkStyle}><input type="checkbox" checked={prefs.weekly_enabled} onChange={e=>change('weekly_enabled',e.target.checked)}/> Weekly · Sunday at 7:00 PM</label>
    <label style={checkStyle}><input type="checkbox" checked={prefs.monthly_enabled} onChange={e=>change('monthly_enabled',e.target.checked)}/> Monthly · 1st of the month at 9:00 AM (previous month)</label>
    <div style={{fontSize:12,fontWeight:850,color:'var(--text-muted)',marginTop:14,marginBottom:4}}>Include in summaries</div>
    {options.map(([key,label])=><label key={key} style={checkStyle}><input type="checkbox" checked={prefs[key]} onChange={e=>change(key,e.target.checked)}/>{label}</label>)}
    <button type="button" className="settings-save-btn" onClick={save} disabled={loading||saving}>{loading?'Loading…':saving?'Saving…':'Save summary preferences'}</button>
    {message&&<div className="settings-alert" role="status" style={{color:'var(--text-muted)',background:'var(--surface-soft)'}}>{message}</div>}
    <div style={{fontSize:11,color:'var(--text-faint)',marginTop:10,lineHeight:1.5}}>Transaction alerts remain enabled for all transaction types. Lock-screen text shows the description and category; the amount appears in the notification title.</div>
  </div>
}
