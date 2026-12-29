'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

const supabase = createClient()

function urlBase64ToUint8Array(base64String: string) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
    const rawData = atob(base64)
    return new Uint8Array(Array.from(rawData, (character) => character.charCodeAt(0)))
}

export type PushState = 'unsupported' | 'denied' | 'prompt' | 'subscribed' | 'loading'

export function usePushNotifications() {
    const [state, setState] = useState<PushState>('loading')
    const [error, setError] = useState<string | null>(null)
    const registrationRef = useRef<ServiceWorkerRegistration | null>(null)
    const subscriptionRef = useRef<PushSubscription | null>(null)

    // Prepare the service worker before the user taps Enable. On iOS, the
    // permission request and PushManager.subscribe() must be initiated by
    // the user's click, not after an unrelated authentication/network await.
    useEffect(() => {
        if (typeof window === 'undefined') return

        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
            setState('unsupported')
            return
        }

        let cancelled = false
        const initialize = async () => {
            try {
                const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
                await navigator.serviceWorker.ready
                if (cancelled) return
                registrationRef.current = registration

                const permission = Notification.permission
                if (permission === 'denied') {
                    setState('denied')
                    return
                }

                const existing = await registration.pushManager.getSubscription()
                subscriptionRef.current = existing
                if (!existing) {
                    setState('prompt')
                    return
                }

                const { data: auth, error: authError } = await supabase.auth.getUser()
                if (authError) throw authError
                if (!auth.user) {
                    setState('prompt')
                    return
                }

                const { data, error: queryError } = await supabase
                    .from('push_subscriptions')
                    .select('id')
                    .eq('user_id', auth.user.id)
                    .eq('endpoint', existing.endpoint)
                    .maybeSingle()

                if (queryError) throw queryError
                setState(data ? 'subscribed' : 'prompt')
            } catch (cause) {
                if (cancelled) return
                setError(cause instanceof Error ? cause.message : 'Unable to initialize push notifications')
                setState('prompt')
            }
        }

        void initialize()
        return () => { cancelled = true }
    }, [])

    const subscribe = useCallback(async () => {
        setError(null)

        if (!registrationRef.current) {
            setError('The notification service is still preparing. Please wait a moment and try again.')
            setState('prompt')
            return
        }

        try {
            // This must be the first asynchronous operation in the click
            // handler so iOS Safari sees the permission request as user-initiated.
            const permissionPromise = Notification.permission === 'granted'
                ? Promise.resolve<NotificationPermission>('granted')
                : Notification.requestPermission()

            const permission = await permissionPromise
            if (permission !== 'granted') {
                setState(permission === 'denied' ? 'denied' : 'prompt')
                return
            }

            const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
            if (!vapidKey) throw new Error('Push notifications are not configured on the server (missing VAPID public key).')

            // Reuse an existing browser subscription, otherwise subscribe now
            // while still in the user-initiated enable flow.
            let subscription = subscriptionRef.current
            if (!subscription) {
                subscription = await registrationRef.current.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(vapidKey),
                })
                subscriptionRef.current = subscription
            }

            const { data: auth, error: authError } = await supabase.auth.getUser()
            if (authError) throw authError
            if (!auth.user) throw new Error('Please sign in again before enabling notifications.')

            const json = subscription.toJSON()
            if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
                throw new Error('The browser returned an incomplete push subscription. Please try again.')
            }

            const { error: dbError } = await supabase.from('push_subscriptions').upsert(
                {
                    user_id: auth.user.id,
                    endpoint: json.endpoint,
                    p256dh: json.keys.p256dh,
                    auth: json.keys.auth,
                },
                { onConflict: 'user_id,endpoint' }
            )
            if (dbError) throw dbError

            setState('subscribed')
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Failed to enable notifications')
            setState(Notification.permission === 'denied' ? 'denied' : 'prompt')
        }
    }, [])

    const unsubscribe = useCallback(async () => {
        setError(null)
        setState('loading')
        try {
            const registration = registrationRef.current ?? await navigator.serviceWorker.ready
            const subscription = await registration.pushManager.getSubscription()

            if (subscription) {
                const { data: auth, error: authError } = await supabase.auth.getUser()
                if (authError) throw authError
                if (auth.user) {
                    const { error: deleteError } = await supabase
                        .from('push_subscriptions')
                        .delete()
                        .eq('user_id', auth.user.id)
                        .eq('endpoint', subscription.endpoint)
                    if (deleteError) throw deleteError
                }
                await subscription.unsubscribe()
                subscriptionRef.current = null
            }

            setState('prompt')
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Failed to disable notifications')
            setState('subscribed')
        }
    }, [])

    return { state, error, subscribe, unsubscribe }
}
