// Service worker for My Wallet web push notifications.
self.addEventListener('push', (event) => {
    // Safari requires every received push to produce a user-visible notification.
    let data = {}
    try {
        data = event.data ? event.data.json() : {}
    } catch {
        data = { title: 'My Wallet', body: event.data ? event.data.text() : '' }
    }

    const title = data.title || 'My Wallet'
    const options = {
        body: data.body || '',
        icon: data.icon || '/pokYnDnWDsRyLUz.png',
        badge: data.badge || '/pokYnDnWDsRyLUz.png',
        tag: data.tag || 'wallet',
        data: { url: data.url || '/dashboard', ...(data.data || {}) },
    }

    event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
    event.notification.close()
    if (event.action === 'dismiss') return

    const targetUrl = new URL(event.notification.data?.url || '/dashboard', self.location.origin).href
    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            for (const client of clientList) {
                if (client.url.startsWith(self.location.origin) && 'focus' in client) {
                    if ('navigate' in client) void client.navigate(targetUrl)
                    return client.focus()
                }
            }
            return clients.openWindow ? clients.openWindow(targetUrl) : undefined
        })
    )
})

self.addEventListener('activate', (event) => {
    event.waitUntil(clients.claim())
})
