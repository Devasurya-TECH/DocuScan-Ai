import { useSyncExternalStore } from 'react'
import { API_BASE } from './config'

/*
 * Is the API awake?
 *
 * The backend runs on Render's free plan, which stops the server after
 * 15 minutes without traffic. The next request starts it again, and that
 * takes about a minute. During that minute requests hang or fail, so instead
 * of letting an upload error out, the app pings /api/health/ until the server
 * answers, shows the visitor a timer while it waits, and holds API calls
 * until the server is ready.
 */

export const EXPECTED_SECONDS = 60 // a typical free-plan start
export const SLOW_SECONDS = 90 // after this, say it is taking longer than usual
const GIVE_UP_SECONDS = 180 // after this, stop and offer a retry button
const FIRST_TIMEOUT_MS = 4000 // an awake server answers in well under a second
const WAKING_TIMEOUT_MS = 20000 // while starting, Render holds requests until the app is up
const SHOW_AFTER_MS = 1500 // don't flash the banner for a merely slow response
const RETRY_EVERY_MS = 2000
const RECHECK_AFTER_MS = 10 * 60 * 1000 // the server may have gone back to sleep

let state = {
  status: 'unknown', // unknown | checking | waking | ready | down
  startedAt: null, // when the current wait began
  elapsed: 0, // seconds waited so far (or the total, once ready)
  wokeUp: false, // true right after a wait ends, for the "ready" message
  pending: 0, // actions (uploads, sign-ins) waiting for the server
  queued: false, // whether anything waited during the current start
}
let lastOkAt = 0
let loop = null
let ticker = null
let waiters = []
const listeners = new Set()

function set(patch) {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

const secondsSince = (time) => Math.floor((Date.now() - time) / 1000)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function ping(timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${API_BASE}/health/`, { cache: 'no-store', signal: controller.signal })
    if (!response.ok) return false
    const body = await response.json()
    return body?.status === 'healthy'
  } catch {
    return false // timeout, network error, or a non-JSON "starting up" page
  } finally {
    clearTimeout(timer)
  }
}

function startTicker() {
  if (ticker) return
  ticker = setInterval(() => {
    if (state.status !== 'waking' || !state.startedAt) return
    set({ elapsed: secondsSince(state.startedAt) })
  }, 1000)
}

function stopTicker() {
  clearInterval(ticker)
  ticker = null
}

function settle(ok) {
  const pending = waiters
  waiters = []
  pending.forEach(({ resolve, reject }) => (ok ? resolve() : reject(new Error('server-down'))))
}

function beginWaiting(startedAt) {
  if (state.status === 'waking') return
  set({ status: 'waking', startedAt, elapsed: secondsSince(startedAt), wokeUp: false })
  startTicker()
}

async function run() {
  const afterFailure = state.status === 'down'
  const startedAt = Date.now()
  set({ status: 'checking', startedAt, elapsed: 0, wokeUp: false, queued: false })
  const reveal = setTimeout(() => { if (state.status === 'checking') beginWaiting(startedAt) }, SHOW_AFTER_MS)
  let attempt = 0
  try {
    for (;;) {
      const ok = await ping(attempt === 0 ? FIRST_TIMEOUT_MS : WAKING_TIMEOUT_MS)
      attempt += 1
      if (ok) {
        const waited = state.status === 'waking' || afterFailure
        stopTicker()
        lastOkAt = Date.now()
        set({ status: 'ready', wokeUp: waited, elapsed: secondsSince(startedAt) })
        settle(true)
        return true
      }
      if (state.status === 'checking') beginWaiting(startedAt)
      if (secondsSince(startedAt) >= GIVE_UP_SECONDS) {
        stopTicker()
        set({ status: 'down', elapsed: secondsSince(startedAt) })
        settle(false)
        return false
      }
      await sleep(RETRY_EVERY_MS)
    }
  } finally {
    clearTimeout(reveal)
    loop = null
  }
}

/** Start checking the server, unless a check is already running. */
export function checkServer() {
  loop ||= run()
  return loop
}

const isFresh = () => state.status === 'ready' && Date.now() - lastOkAt < RECHECK_AFTER_MS

/** Resolve once the server answers; reject if it never starts. */
export function whenServerReady() {
  if (isFresh()) return Promise.resolve()
  const done = new Promise((resolve, reject) => waiters.push({ resolve, reject }))
  checkServer()
  set({ pending: state.pending + 1, queued: true })
  return done.finally(() => set({ pending: Math.max(0, state.pending - 1) }))
}

/** Any successful API response proves the server is up. */
export function markServerOk() {
  lastOkAt = Date.now()
  if (state.status === 'unknown') set({ status: 'ready' })
}

/** A request failed the way a sleeping server fails: check again. */
export function reportServerTrouble() {
  lastOkAt = 0
  if (state.status === 'ready') set({ status: 'unknown', wokeUp: false })
  checkServer()
}

export const dismissReadyMessage = () => set({ wokeUp: false })
export const serverIsReady = isFresh

/** Re-check when the visitor comes back to a tab that sat idle long enough for the server to sleep. */
export function watchServer() {
  checkServer()
  const onVisible = () => {
    if (document.visibilityState === 'visible' && state.status === 'ready' && !isFresh()) checkServer()
  }
  document.addEventListener('visibilitychange', onVisible)
  return () => document.removeEventListener('visibilitychange', onVisible)
}

const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener) }
const snapshot = () => state

export function useServerStatus() {
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

export function formatWait(seconds) {
  const s = Math.max(0, seconds | 0)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
