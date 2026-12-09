// Ready check and champion select helpers. Never touches window, document or
// fetch at import time; everything is passed to startTools.

const PHASE_PATH = '/lol-gameflow/v1/gameflow-phase'
const READY_CHECK_PATH = '/lol-matchmaking/v1/ready-check'
const SWAP_PATH = '/lol-champ-select/v1/session/bench/swap/'
const DECLINE_SELECTOR = '.ready-check-button-decline'
const BENCH_ITEM_SELECTOR = '.champion-bench-item'
const THROTTLE_MS = 200

// A random wait of 1 to 3 seconds before accepting.
export function acceptDelay(random) {
  return 1000 + Math.floor(random() * 2000)
}

export function championIdFromIcon(text) {
  const match = /champion-icons\/(\d+)\.png/.exec(String(text || ''))
  return match ? Number(match[1]) : null
}

// Same exact-uri rule as eventPayload in index.js, kept local so this module
// does not import index.js (which imports this one).
function payloadOf(event, path) {
  if (!event || event.uri !== path) return undefined
  return event.eventType === 'Delete' ? null : event.data
}

function warn(what, e) {
  console.warn('[room-shuffle] ' + what, e)
}

function classesOf(el) {
  try {
    return Array.from(el.classList || [])
  } catch (e) {
    return []
  }
}

function stripDisabled(el) {
  for (const cls of classesOf(el)) {
    if (cls.endsWith('-disabled')) el.classList.remove(cls)
  }
}

export function startTools({
  socket,
  settings,
  fetchFn,
  doc,
  random = Math.random,
  MutationObserverCtor = globalThis.MutationObserver
}) {
  let phase = null
  let sawPhaseEvent = false
  let playerResponse = 'None'
  let paused = false
  let acceptTimer = null
  let acceptDone = false
  let domTimer = null

  async function post(path, what) {
    try {
      const res = await fetchFn(path, { method: 'POST' })
      if (!res || !res.ok) warn(what + ' failed', res && res.status)
    } catch (e) {
      warn(what + ' failed', e)
    }
  }

  function cancelAccept() {
    if (acceptTimer !== null) clearTimeout(acceptTimer)
    acceptTimer = null
  }

  // Arms one accept per ready check; does nothing while one is pending or done.
  function armAccept() {
    if (acceptTimer !== null || acceptDone || paused) return
    if (phase !== 'ReadyCheck' || settings.get('autoAccept') !== true) return
    acceptTimer = setTimeout(() => {
      acceptTimer = null
      if (settings.get('autoAccept') !== true || phase !== 'ReadyCheck') return
      if (playerResponse !== 'None' || paused) return
      acceptDone = true
      post(READY_CHECK_PATH + '/accept', 'accept')
    }, acceptDelay(random))
  }

  function onPhase(value) {
    const next = typeof value === 'string' ? value : null
    const previous = phase
    phase = next
    if (next === 'Lobby' || next === 'None') paused = false
    if (previous === 'ReadyCheck' && next !== 'ReadyCheck') {
      cancelAccept()
      acceptDone = false
      playerResponse = 'None'
    }
    if (next === 'ReadyCheck' && previous !== 'ReadyCheck') armAccept()
    scheduleDom()
  }

  function onReadyCheck(data) {
    const response = data && data.playerResponse
    playerResponse = typeof response === 'string' ? response : 'None'
    if (playerResponse === 'Declined') {
      paused = true
      cancelAccept()
    }
  }

  // --- DOM work: re-enable the decline button and bench items.
  function fixDeclineButton() {
    const button = doc.querySelector(DECLINE_SELECTOR)
    if (!button) return
    stripDisabled(button)
    // The decline element may itself be the flat button carrying `disabled`.
    if (typeof button.getAttribute === 'function' && button.getAttribute('disabled') !== null) {
      button.removeAttribute('disabled')
    }
    for (const el of Array.from(button.querySelectorAll('*'))) stripDisabled(el)
    for (const el of Array.from(button.querySelectorAll('lol-uikit-flat-button'))) {
      el.removeAttribute('disabled')
    }
  }

  function fixBench() {
    const container = doc.querySelector('.bench-container')
    if (!container) return
    for (const item of Array.from(container.querySelectorAll(BENCH_ITEM_SELECTOR))) {
      for (const cls of classesOf(item)) {
        if (cls.startsWith('on-cooldown')) item.classList.remove(cls)
      }
      for (const mask of Array.from(item.querySelectorAll('.cooldown-mask'))) {
        if (mask.style) mask.style.display = 'none'
      }
    }
  }

  function runDom() {
    try {
      if (phase === 'ReadyCheck' && settings.get('declineAfterAccept') === true) fixDeclineButton()
      if (phase === 'ChampSelect' && settings.get('benchNoCooldown') === true) fixBench()
    } catch (e) {
      warn('dom update failed', e)
    }
  }

  // At most one DOM pass per THROTTLE_MS, and only in the phases that need it.
  function scheduleDom() {
    if (domTimer !== null) return
    if (phase !== 'ReadyCheck' && phase !== 'ChampSelect') return
    domTimer = setTimeout(() => {
      domTimer = null
      runDom()
    }, THROTTLE_MS)
  }

  // --- Clicks, captured so re-rendered elements need no listeners of their own.
  function handleClick(event) {
    try {
      const target = event && event.target
      if (!target || typeof target.closest !== 'function') return
      if (phase === 'ReadyCheck' && settings.get('declineAfterAccept') === true) {
        if (target.closest(DECLINE_SELECTOR)) {
          event.preventDefault()
          event.stopPropagation()
          post(READY_CHECK_PATH + '/decline', 'decline')
          return
        }
      }
      if (phase === 'ChampSelect' && settings.get('benchNoCooldown') === true) {
        const item = target.closest(BENCH_ITEM_SELECTOR)
        if (!item) return
        const classes = classesOf(item)
        if (classes.includes('empty-bench-item') || classes.includes('locked-out')) return
        const id = benchChampionId(item)
        if (id === null) return
        event.preventDefault()
        event.stopPropagation()
        post(SWAP_PATH + id, 'bench swap')
      }
    } catch (e) {
      warn('click handler failed', e)
    }
  }

  function benchChampionId(item) {
    const sources = [item, ...Array.from(item.querySelectorAll('[style], img'))]
    for (const el of sources) {
      const text = [el.getAttribute && el.getAttribute('style'), el.src, el.style && el.style.backgroundImage]
      for (const t of text) {
        const id = championIdFromIcon(t)
        if (id !== null) return id
      }
    }
    return null
  }

  try {
    socket.observe(PHASE_PATH, event => {
      try {
        const value = payloadOf(event, PHASE_PATH)
        if (value === undefined) return
        sawPhaseEvent = true
        onPhase(value)
      } catch (e) {
        warn('tools phase event failed', e)
      }
    })
    socket.observe(READY_CHECK_PATH, event => {
      try {
        const data = payloadOf(event, READY_CHECK_PATH)
        if (data === undefined) return
        onReadyCheck(data)
      } catch (e) {
        warn('ready check event failed', e)
      }
    })
  } catch (e) {
    warn('tools observe failed', e)
  }

  try {
    settings.onChange(key => {
      if (key === 'autoAccept') armAccept()
      scheduleDom()
    })
  } catch (e) {
    warn('tools settings hook failed', e)
  }

  try {
    doc.addEventListener('click', handleClick, true)
    if (typeof MutationObserverCtor === 'function' && doc.body) {
      new MutationObserverCtor(scheduleDom).observe(doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class']
      })
    }
  } catch (e) {
    warn('tools dom hook failed', e)
  }

  // Initial phase, unless an event already told us.
  ;(async () => {
    try {
      const res = await fetchFn(PHASE_PATH)
      if (res && res.ok && !sawPhaseEvent) onPhase(await res.json())
    } catch (e) {
      warn('tools phase fetch failed', e)
    }
  })()
}
