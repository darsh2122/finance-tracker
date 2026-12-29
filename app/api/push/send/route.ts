import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { sendPushToUser } from '@/lib/services/push.server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
    try {
        const body = await request.json().catch(() => null)
        const { userId, title, message, url, tag, secret } = body ?? {}

        if (!userId || !title || !message) {
            return NextResponse.json({ error: 'userId, title, and message are required.' }, { status: 400 })
        }

        // User requests may only send notifications to their own account.
        // Internal callers may use a configured secret.
        if (secret) {
            if (!process.env.INTERNAL_API_SECRET || secret !== process.env.INTERNAL_API_SECRET) {
                return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
            }
        } else {
            const supabase = await createClient()
            const { data: auth, error: authError } = await supabase.auth.getUser()
            if (authError || !auth.user || auth.user.id !== userId) {
                return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
            }
        }

        const result = await sendPushToUser(userId, {
            title: String(title),
            body: String(message),
            url: typeof url === 'string' ? url : '/dashboard',
            tag: typeof tag === 'string' ? tag : 'wallet',
        })

        return NextResponse.json(result, { status: result.sent > 0 ? 200 : 502 })
    } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'Unknown push delivery error'
        console.error('[push/send] Notification delivery failed:', message)
        return NextResponse.json({ error: message }, { status: 500 })
    }
}
