import { NextRequest,NextResponse } from 'next/server'
import { sendFinancialSummary } from '@/lib/services/summary.server'
export const dynamic='force-dynamic'
export const runtime='nodejs'
export const maxDuration=60
function torontoParts(){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',weekday:'short',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());return {day:parts.find(p=>p.type==='weekday')?.value,hour:Number(parts.find(p=>p.type==='hour')?.value)}}
export async function GET(request:NextRequest){const secret=process.env.CRON_SECRET;if(!secret||request.headers.get('authorization')!==`Bearer ${secret}`)return NextResponse.json({error:'Unauthorized'},{status:401});const local=torontoParts();if(local.day!=='Sun'||local.hour!==19)return NextResponse.json({success:true,skipped:true,reason:'Outside Sunday 7 PM Toronto time'});try{return NextResponse.json({success:true,...await sendFinancialSummary('weekly')})}catch(e){const message=e instanceof Error?e.message:'Unknown error';console.error('[weekly-summary]',message);return NextResponse.json({error:message},{status:500})}}
