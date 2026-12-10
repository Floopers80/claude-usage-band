import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Limit } from '../types'

const limits = atom({ plugin: 'usage-band', key: 'limits' } as const, [])

const left = (iso?: string) => {
  if (!iso) return ''
  const m = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 60000))
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  return d ? `${d}d${h}h` : `${h}h${String(m % 60).padStart(2, '0')}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const refresh = async () => {
      // Account-wide usage (same source as the app's own gauge), so use elsewhere shows up too.
      try {
        const auth = (await $.session.authorize())?.handle
        if (auth) {
          const r = await $.http.fetch('https://api.anthropic.com/api/oauth/usage', {
            auth,
            headers: { 'anthropic-beta': 'oauth-2025-04-20' },
            timeoutMs: 10_000,
          })
          if (r.ok) {
            const j = JSON.parse(r.text)
            const fresh: Limit[] = (['five_hour', 'seven_day'] as const)
              .filter(k => j[k] && typeof j[k].utilization === 'number')
              .map(k => ({ kind: k, percentUsed: j[k].utilization, resetsAt: j[k].resets_at ?? undefined }))
            if (fresh.length) {
              await update($, limits, () => fresh)
              await $.store.set('limits', fresh) // shown at the next session's start
              return
            }
          }
        }
      } catch {}
      // Fallback: the figures of this session's last response.
      const u = await $.session.usage()
      await update($, limits, () => [...u.rateLimits]) // new array so the countdown redraws
    }
    const cached = await $.store.get('limits')
    if (Array.isArray(cached)) await update($, limits, () => cached as Limit[])
    await refresh()
    $.clock.every(60_000, refresh)
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) await update($, limits, () => e.rateLimits)
    return next(e)
  })

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const all: Limit[] = await read($, limits)
    const five = all.find(l => l.kind === 'five_hour')
    const week = all.find(l => l.kind === 'seven_day')
    if (!five && !week) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const p = five?.percentUsed ?? 0
    const color = p >= 90 ? 'red' : p >= 70 ? 'yellow' : 'green'
    const part = (l?: Limit) => (l ? `${Math.round(l.percentUsed)}% ${left(l.resetsAt)}`.trim() : '')
    const text = [part(five), part(week)].filter(Boolean).join(' · ')

    return (
      <Box>
        <Text color={color}>● </Text>
        <Text dimColor>{text} </Text>
        {await next(e)}
      </Box>
    )
  })
}
