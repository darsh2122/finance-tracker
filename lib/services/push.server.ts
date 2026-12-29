import 'server-only'
import webpush from 'web-push'
import { createClient } from '@supabase/supabase-js'

let supabaseAdmin: ReturnType<typeof createClient> | null = null
let vapidConfigured = false

function getSupabaseAdmin() {
    if (supabaseAdmin) return supabaseAdmin

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !serviceRoleKey) {
        throw new Error('Push notifications are not configured: missing Supabase server credentials.')
    }

    supabaseAdmin = createClient(url, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
    })
    return supabaseAdmin
}

function ensureVapidDetails() {
    if (vapidConfigured) return

    const subject = process.env.VAPID_SUBJECT
    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
    const privateKey = process.env.VAPID_PRIVATE_KEY
    if (!subject || !publicKey || !privateKey) {
        throw new Error('Push notifications are not configured: set VAPID_SUBJECT, NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Vercel.')
    }

    webpush.setVapidDetails(subject, publicKey, privateKey)
    vapidConfigured = true
}

type StoredPushSubscription = {
    id: string
    endpoint: string
    p256dh: string
    auth: string
}

export type PushPayload = {
    title: string
    body: string
    url?: string
    tag?: string
    icon?: string
}

export async function sendPushToUser(userId: string, payload: PushPayload) {
    ensureVapidDetails()

    const { data: subscriptions, error: queryError } = await getSupabaseAdmin()
        .from('push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .eq('user_id', userId)

    if (queryError) {
        throw new Error(`Unable to read push subscriptions: ${queryError.message}`)
    }
    // The project has no generated Supabase Database types, so this table query
    // is inferred as never[]. Narrow the selected columns to the row shape used here.
    const subscriptionRows = (subscriptions ?? []) as unknown as StoredPushSubscription[]

    if (!subscriptionRows.length) {
        return { sent: 0, failed: 0, errors: ['No push subscription is registered for this user/device.'] }
    }

    const results = await Promise.allSettled(subscriptionRows.map(async (subscription) => {
        try {
            await webpush.sendNotification(
                {
                    endpoint: subscription.endpoint,
                    keys: { p256dh: subscription.p256dh, auth: subscription.auth },
                },
                JSON.stringify({
                    title: payload.title,
                    body: payload.body,
                    url: payload.url ?? '/dashboard',
                    tag: payload.tag ?? 'wallet',
                    icon: payload.icon ?? '/pokYnDnWDsRyLUz.png',
                    badge: '/pokYnDnWDsRyLUz.png',
                }),
                { TTL: 60, urgency: 'high' }
            )
        } catch (cause) {
            const statusCode = (cause as { statusCode?: number }).statusCode
            if (statusCode === 404 || statusCode === 410) {
                const { error: deleteError } = await getSupabaseAdmin()
                    .from('push_subscriptions')
                    .delete()
                    .eq('id', subscription.id)
                if (deleteError) {
                    throw new Error(`Push endpoint expired and cleanup failed: ${deleteError.message}`)
                }
            }
            throw cause
        }
    }))

    const errors = results.flatMap((result) =>
        result.status === 'rejected'
            ? [result.reason instanceof Error ? result.reason.message : String(result.reason)]
            : []
    )
    const sent = results.length - errors.length
    return { sent, failed: errors.length, errors }
}
