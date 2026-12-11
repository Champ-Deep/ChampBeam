// PostHog product analytics for the Champbeam app.
//
// Off unless VITE_POSTHOG_KEY is set at build time (the project API key,
// phc_...). VITE_POSTHOG_HOST is optional and defaults to PostHog Cloud US; use
// https://eu.i.posthog.com for EU Cloud or your own URL for a self-hosted one.
// With no key nothing loads, so local dev, tests and preview builds stay silent.
//
// Loaded with PostHog's own snippet rather than the posthog-js package, so the
// app gains no npm dependency. The snippet queues calls until the library
// arrives from PostHog's asset host.

type PostHogStub = unknown[] & {
  __SV?: number
  _i?: unknown[]
  init?: (key: string, config: Record<string, unknown>, name?: string) => void
  [method: string]: unknown
}

declare global {
  interface Window {
    posthog?: PostHogStub
  }
}

const DEFAULT_HOST = 'https://us.i.posthog.com'

const STUB_METHODS = (
  'capture identify alias people.set people.set_once set_config register register_once unregister ' +
  'opt_out_capturing has_opted_out_capturing opt_in_capturing reset isFeatureEnabled onFeatureFlags ' +
  'getFeatureFlag getFeatureFlagPayload reloadFeatureFlags group onSessionId'
).split(' ')

function assetHost(apiHost: string): string {
  // us.i.posthog.com serves its library from us-assets.i.posthog.com, eu likewise.
  // A self-hosted instance serves it from itself.
  return apiHost.replace('.i.posthog.com', '-assets.i.posthog.com')
}

export function posthogConfig(env: Record<string, unknown> = import.meta.env ?? {}) {
  const rawKey = env.VITE_POSTHOG_KEY
  const rawHost = env.VITE_POSTHOG_HOST
  const key = (typeof rawKey === 'string' ? rawKey : '').trim()
  const host = (typeof rawHost === 'string' ? rawHost : '').trim().replace(/\/+$/, '') || DEFAULT_HOST
  return { key, host, enabled: key.length > 0 }
}

export function initPostHog(env: Record<string, unknown> = import.meta.env ?? {}): boolean {
  const { key, host, enabled } = posthogConfig(env)
  if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') return false
  const existing = window.posthog
  if (existing && existing.__SV) return true

  const ph = (existing ?? []) as PostHogStub
  window.posthog = ph
  ph._i = []
  ph.init = (apiKey, config, name) => {
    const script = document.createElement('script')
    script.type = 'text/javascript'
    script.crossOrigin = 'anonymous'
    script.async = true
    script.src = assetHost(String(config.api_host)) + '/static/array.js'
    document.head.appendChild(script)

    const target = ph
    for (const method of STUB_METHODS) {
      const [head = method, tail] = method.split('.')
      const owner = (tail !== undefined ? ((target[head] ??= []) as PostHogStub) : target)
      const fn = tail ?? method
      owner[fn] = (...args: unknown[]) => {
        owner.push([fn, ...args])
      }
    }
    ph._i ??= []
    ph._i.push([apiKey, config, name])
  }
  ph.__SV = 1

  ph.init(key, {
    api_host: host,
    // Only signed-in users who are identified get a person profile.
    person_profiles: 'identified_only',
    // The app is a single-page app; count route changes as page views.
    capture_pageview: 'history_change',
    capture_pageleave: true,
    // Analytics only. Session replay stays off until it is chosen deliberately.
    disable_session_recording: true,
    respect_dnt: true,
  })
  return true
}
