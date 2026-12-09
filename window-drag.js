// The League client drags its main window from a native top "drag bar" whenever
// its drag flag is on; CSS regions and page scripts do not reach it. Our buttons
// sit on that bar, so the flag is switched off while the pointer is over our UI
// (through the client's native bridge) and back on everywhere else.

function isOurs(target, selector) {
  return !!(target && typeof target.closest === 'function' && target.closest(selector))
}

export function startDragGuard({ doc, win, selector }) {
  let off = false
  let pressed = false

  const set = wantOff => {
    if (off === wantOff) return
    off = wantOff
    try {
      if (typeof win.riotInvoke !== 'function') return
      win.riotInvoke({
        request: JSON.stringify({ name: 'Mouse.SetDragEnabled', params: [!wantOff] })
      })
    } catch (e) {
      console.warn('[room-shuffle] drag guard failed', e)
    }
  }
  const guarded = fn => event => {
    try {
      fn(event)
    } catch (e) {
      console.warn('[room-shuffle] drag guard failed', e)
    }
  }

  doc.addEventListener('mouseover', guarded(event => {
    if (pressed) return
    set(isOurs(event.target, selector))
  }), true)
  doc.addEventListener('mousedown', guarded(event => {
    if (event.button === 0 && isOurs(event.target, selector)) pressed = true
  }), true)
  doc.addEventListener('mouseout', guarded(event => {
    if (event.relatedTarget === null) set(false)
  }), true)
  win.addEventListener('blur', guarded(() => set(false)))
  win.addEventListener('mouseup', guarded(event => {
    if (!pressed) return
    pressed = false
    const under = typeof doc.elementFromPoint === 'function'
      ? doc.elementFromPoint(event.clientX, event.clientY)
      : null
    set(isOurs(under, selector))
  }))

  return { isOff: () => off }
}
