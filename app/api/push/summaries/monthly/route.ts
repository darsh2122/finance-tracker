import { NextRequest,NextResponse } from 'next/server'
import { sendFinancialSummary } from '@/lib/services/summary.server'
export const dynamic='force-dynamic'
export const runtime='nodejs'
export const maxDuration=60
function torontoParts(){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());return {day:Number(parts.find(p=>p.type==='day')?.value),hour:Number(parts.find(p=>p.type==='hour')?.value)}}
export async function GET(request:NextRequest){const secret=process.env.CRON_SECRET;if(!secret||request.headers.get('authorization')!==`Bearer ${secret}`)return NextResponse.json({error:'Unauthorized'},{status:401});const local=torontoParts();if(local.day!==1||local.hour!==9)return NextResponse.json({success:true,skipped:true,reason:'Outside 9 AM on the first day of the month in Toronto'});try{return NextResponse.json({success:true,...await sendFinancialSummary('monthly')})}catch(e){const message=e instanceof Error?e.message:'Unknown error';console.error('[monthly-summary]',message);return NextResponse.json({error:message},{status:500})}}
