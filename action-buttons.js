// The three actions (Shuffle, Confirm, Remind) as a row of buttons right
// next to the settings gear. The row shows only while the gear sits at the
// custom lobby's INVITE spot. DOM glue only: the texts and states come from
// index.js; nothing here touches the DOM at import time and nothing throws
// into the client.

export const ACTIONS_ID = 'room-shuffle-actions'
export const ACTIONS_STYLE_ID = 'room-shuffle-actions-style'
export const ACTION_NAMES = ['shuffle', 'confirm', 'remind']
// Right edge of the row to the gear, and the row height (the gear and INVITE height).
export const GEAR_GAP = 8
export const ROW_HEIGHT = 32
// The client's display font, as its own flat buttons (INVITE) use it: they set
// it inside their shadow root, so it cannot be read from the light DOM.
export const BUTTON_FONT = 'var(--font-display, "LoL Display", serif)'

const ACTIONS_CSS = `
#${ACTIONS_ID}{position:fixed;left:0;top:0;display:none;gap:6px;height:${ROW_HEIGHT}px;z-index:99999;
  box-sizing:border-box;transform:translateX(-100%);pointer-events:auto;user-select:none}
#${ACTIONS_ID} button{height:${ROW_HEIGHT}px;margin:0;padding:0 12px;box-sizing:border-box;white-space:nowrap;
  font-family:${BUTTON_FONT};font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;cursor:pointer;
  color:#cdbe91;background:#1e2328;border:1px solid #785a28;border-radius:0;outline:none}
#${ACTIONS_ID} button:hover:not(:disabled){color:#f0e6d2;border-color:#c8aa6e;
  background:linear-gradient(#2c333a,#1e2328)}
#${ACTIONS_ID} button:disabled{color:#5c5b57;border-color:#3c3c41;cursor:default}
`

// index.js pushes the buttons' state with setState: { shuffle, send, remind },
// each { label, disabled, title }, or null (hidden). The settings button pushes
// the gear's spot with place().
export function startActionButtons({ doc, win, onAction, reattach }) {
  const style = doc.createElement('style')
  style.id = ACTIONS_STYLE_ID
  style.textContent = ACTIONS_CSS
  doc.head.appendChild(style)

  const root = doc.createElement('div')
  root.id = ACTIONS_ID
  const buttons = {}
  for (const name of ACTION_NAMES) {
    const button = doc.createElement('button')
    button.addEventListener('click', () => {
      try {
        if (!button.disabled) onAction(name)
      } catch (e) {
        console.warn('[room-shuffle] action failed', e)
      }
    })
    buttons[name] = button
    root.appendChild(button)
  }
  doc.body.appendChild(root)

  let state = null
  let spot = null
  // What was last written, so an unchanged value is never written again.
  let written = {}
  const write = (key, value, fn) => {
    if (written[key] === value) return
    written[key] = value
    fn(value)
  }

  const apply = () => {
    try {
      reattach(style, doc.head || doc.body)
      if (reattach(root, doc.body)) written = {}
      const visible = Boolean(state) && spot !== null && spot.anchor === 'invite'
      write('display', visible ? 'flex' : 'none', v => (root.style.display = v))
      if (!visible) return
      write('left', spot.left - GEAR_GAP, v => (root.style.left = v + 'px'))
      write('top', spot.top, v => (root.style.top = v + 'px'))
      for (const name of ACTION_NAMES) {
        const item = state[name]
        const button = buttons[name]
        write(name + '.label', item.label, v => (button.textContent = v))
        write(name + '.disabled', item.disabled === true, v => (button.disabled = v))
        write(name + '.title', item.title || '', v => (button.title = v))
      }
    } catch (e) {
      console.warn('[room-shuffle] action buttons failed', e)
    }
  }

  return {
    root,
    setState(next) {
      state = next
      apply()
    },
    // The gear's spot: { left, top, size, anchor } with anchor 'invite' | 'normal' | 'topBar' | null.
    place(next) {
      spot = next && Number.isFinite(next.left) && Number.isFinite(next.top) ? next : null
      apply()
    }
  }
}
