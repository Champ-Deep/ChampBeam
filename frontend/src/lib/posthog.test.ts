import { afterEach, describe, expect, it } from 'vitest'
import { initPostHog, posthogConfig } from './posthog'

afterEach(() => {
  delete window.posthog
  document.head.querySelectorAll('script[src*="array.js"]').forEach((s) => s.remove())
})

describe('posthog', () => {
  it('does nothing without a key', () => {
    expect(initPostHog({})).toBe(false)
    expect(window.posthog).toBeUndefined()
    expect(document.head.querySelector('script[src*="array.js"]')).toBeNull()
  })

  it('defaults to PostHog Cloud US and trims a trailing slash', () => {
    expect(posthogConfig({ VITE_POSTHOG_KEY: 'phc_x' }).host).toBe('https://us.i.posthog.com')
    expect(posthogConfig({ VITE_POSTHOG_KEY: 'phc_x', VITE_POSTHOG_HOST: 'https://eu.i.posthog.com/' }).host)
      .toBe('https://eu.i.posthog.com')
  })

  it('loads the library from the asset host and queues calls when a key is set', () => {
    expect(initPostHog({ VITE_POSTHOG_KEY: 'phc_x' })).toBe(true)
    const script = document.head.querySelector('script[src*="array.js"]') as HTMLScriptElement
    expect(script.src).toBe('https://us-assets.i.posthog.com/static/array.js')
    const ph = window.posthog as unknown as { capture: (e: string) => void; length: number }
    ph.capture('hello')
    expect(ph.length).toBe(1)
  })
})
