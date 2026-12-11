import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Limit, Status } from '../types'

const limits = atom({ plugin: 'usage-band', key: 'limits' } as const, [])

const status = atom({ plugin: 'usage-band', key: 'status' } as const, 'idle' as Status)

const TOOLS = /\b(claude|chatgpt|gpt|cursor|midjourney|gemini|copilot|dall-?e|stable diffusion|sora|suno|perplexity)\b/i
const OPTIONS = ['Claude', 'ChatGPT', 'Cursor', 'Midjourney'] // $.ui.ask takes at most 4

let original = ''
let result = ''

async function run($: any) {
  const s = await read($, status)
  if (s === 'busy') return
  const box = await $.prompt.read()

  // second click: restore the original draft
  if (s === 'undo' && box.text === result) {
    await $.prompt.fill({ text: original, mode: 'replace' })
    await update($, status, () => 'idle')
    return
  }
  const draft = box.text.trim()
  if (!draft) return

  await update($, status, () => 'busy')
  try {
    let target = draft.match(TOOLS)?.[0]
    if (!target) target = await $.ui.ask('Pour quel outil est ce prompt ?', OPTIONS)

    const skill = await $.agent.call({ tool: 'Skill', input: { skill: 'prompt-master:prompt-master' } })
    if (skill.deny || !skill.text) throw new Error('skill prompt-master introuvable')

    const r = await $.model.complete({
      model: 'claude-sonnet-5-5',
      prompt: `${skill.text}\n\n---\nApply the skill above. Target tool: ${target}.\nRewrite the draft below into the optimized prompt. Reply with ONLY the final prompt, no commentary.\n\nDRAFT:\n${draft}`,
    })
    if (!r.isAnswered || !r.text.trim()) throw new Error('pas de réponse')

    original = box.text
    result = r.text.trim()
    const f = await $.prompt.fill({ text: result, mode: 'replace' })
    if (!f.isFilled) throw new Error('zone de saisie indisponible')
    await update($, status, () => 'undo')
  } catch (err) {
    await update($, status, () => 'idle')
    $.ui.toast(`Master prompt : échec (${(err as Error).message}). Brouillon intact.`)
  }
}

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

    const { Box, Button, Text } = $.ui.resolve(e)
    const s = await read($, status)
    const glyph = s === 'busy' ? '…' : s === 'undo' ? '↺' : '✦'
    // Master prompt: rewrite the draft with the prompt-master skill; click again to undo
    const btn = (
      <Button key="mp-btn" plain onPress={() => run($)}>
        <Text dimColor>{glyph} </Text>
      </Button>
    )
    if (!five && !week) return <Box>{btn}{await next(e)}</Box>
    const p = five?.percentUsed ?? 0
    const color = p >= 90 ? 'red' : p >= 70 ? 'yellow' : 'green'
    const part = (l?: Limit) => (l ? `${Math.round(l.percentUsed)}% ${left(l.resetsAt)}`.trim() : '')
    const text = [part(five), part(week)].filter(Boolean).join(' · ')

    return (
      <Box>
        {btn}
        <Text color={color}>● </Text>
        <Text dimColor>{text} </Text>
        {await next(e)}
      </Box>
    )
  })

  // a hand-edit of the draft ends the undo window
  on('prompt.change', async ($, e, next) => {
    if ((await read($, status)) === 'undo' && e.text !== result) await update($, status, () => 'idle')
    return next(e)
  })
}
