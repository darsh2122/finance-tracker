'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { usePushNotifications } from '@/lib/hooks/usePushNotifications'

const supabase = createClient()

export default function PushNotificationSettings() {
    const { state, error, subscribe, unsubscribe } = usePushNotifications()
    const [testing, setTesting] = useState(false)
    const [testMessage, setTestMessage] = useState<string | null>(null)
    const [testError, setTestError] = useState(false)

    async function sendTestNotification() {
        setTesting(true)
        setTestMessage(null)
        setTestError(false)
        try {
            const { data: auth, error: authError } = await supabase.auth.getUser()
            if (authError) throw authError
            if (!auth.user) throw new Error('Please sign in again.')

            const response = await fetch('/api/push/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: auth.user.id,
                    title: 'My Wallet test notification',
                    message: 'Push notifications are working on this device.',
                    url: '/settings',
                    tag: 'wallet-test',
                }),
            })
            const result = await response.json()
            if (!response.ok || result.sent < 1) {
                throw new Error(result.errors?.join('; ') || result.error || 'The push service did not deliver the test notification.')
            }
            setTestMessage('Test sent. Lock your iPhone or switch apps and check Notification Centre.')
        } catch (cause) {
            setTestError(true)
            setTestMessage(cause instanceof Error ? cause.message : 'Unable to send test notification.')
        } finally {
            setTesting(false)
        }
    }

    if (state === 'unsupported') {
        return (
            <div className="settings-alert" style={{ background: 'var(--surface-soft)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                ⚠️ Push notifications aren't supported in this browser. Open the installed Home Screen app on iOS 16.4 or later.
            </div>
        )
    }

    if (state === 'denied') {
        return (
            <div className="settings-alert settings-alert-red">
                🔇 Notifications are blocked. On your iPhone, open Settings → Notifications → My Wallet and enable Allow Notifications, then reopen the app.
            </div>
        )
    }

    const isOn = state === 'subscribed'
    const isLoading = state === 'loading'

    return (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
            <button
                type="button"
                className="settings-row"
                onClick={() => {
                    setTestMessage(null)
                    if (!isLoading) void (isOn ? unsubscribe() : subscribe())
                }}
                disabled={isLoading}
                aria-pressed={isOn}
                style={{ width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit', background: 'transparent', cursor: isLoading ? 'wait' : 'pointer' }}
            >
                <div className="settings-row-bubble" style={{ background: isOn ? 'var(--purple-grad)' : 'var(--surface-soft)' }}>
                    <span style={{ fontSize: 18 }}>{isOn ? '🔔' : '🔕'}</span>
                </div>
                <div style={{ flex: 1 }}>
                    <div className="settings-row-label">{isLoading ? '⏳ Updating…' : 'Push Notifications'}</div>
                    <div className="settings-row-sub">
                        {isOn ? 'You\'ll get alerts for new transactions' : 'Enable to stay updated on your activity'}
                    </div>
                </div>
                <div className="settings-row-right">
                    <div className="settings-toggle-track" style={{ background: isOn ? 'var(--purple-grad)' : 'var(--surface-tinted)' }}>
                        <div className="settings-toggle-thumb" style={{ left: isOn ? 22 : 3 }} />
                    </div>
                </div>
            </button>

            {error && <div className="settings-alert settings-alert-red" style={{ margin: '14px 18px' }}>⚠️ {error}</div>}

            {isOn && (
                <div style={{ padding: '0 18px 16px' }}>
                    <button type="button" className="settings-save-btn" onClick={sendTestNotification} disabled={testing}>
                        {testing ? '⏳ Sending test…' : 'Send test notification'}
                    </button>
                    {testMessage && (
                        <div className={`settings-alert ${testError ? 'settings-alert-red' : 'settings-alert-light-green'}`} role="status">
                            {testError ? '⚠️' : '✅'} {testMessage}
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
