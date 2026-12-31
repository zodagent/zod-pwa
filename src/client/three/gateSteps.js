// The checks of the splash, one at a time in the same place: each fades in, is checked, gets its tick, and fades out for the next. A check that needs the person (or failed) stays
// until it is done. What to show next is decided again each time from the newest answer of the daemon, so an answer that comes in the middle is never lost.

const FADE = 200 // ms to fade out, and to fade in (gatePanel.js, `#zsetup ol`)
const CHECK = 250 // ms a check that is in place shows its spinner
const HOLD = 400 // ms its tick is seen
const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

/** The check to show now: the next one in place that was not shown yet (one with a warning last), then the first that needs something, else the last one shown stays. */
export function nextStep(steps, seen) {
  const stop = steps.findIndex((s) => s.state !== 'done')
  const done = stop < 0 ? steps : steps.slice(0, stop)
  const order = [...done.filter((s) => !s.warn), ...done.filter((s) => s.warn)]
  return order.find((s) => !seen.has(s.id)) || steps[stop] || order.at(-1) || null
}

/** Plays the checks in `ol`. `make(step)` draws one: { li, focus }. */
export function stepPlayer(win, ol, make) {
  const still = !!win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  const wait = (ms) => new Promise((r) => win.setTimeout(r, ms))
  const seen = new Set()
  let steps = []
  let shown = '' // the id of the check on the page
  let playing = null

  async function spin(li) {
    const mark = li.querySelector('.zk')
    const tick = mark.textContent
    let n = 0
    mark.textContent = SPIN[0]
    const timer = win.setInterval(() => {
      mark.textContent = SPIN[++n % SPIN.length]
    }, 50)
    await wait(CHECK)
    win.clearInterval(timer)
    mark.textContent = tick
  }

  /** Puts a check on the page: a new one fades in, the one already there is only drawn again. */
  function put(s) {
    const { li, focus } = make(s)
    if (shown !== s.id) ol.classList.add('zout')
    ol.replaceChildren(li)
    void ol.offsetWidth // (the fade starts from here)
    ol.classList.remove('zout')
    shown = s.id
    focus?.focus()
    return li
  }

  async function play() {
    for (let s = nextStep(steps, seen); s; s = nextStep(steps, seen)) {
      if (shown && shown !== s.id && !still) {
        ol.classList.add('zout')
        await wait(FADE)
        s = nextStep(steps, seen)
      }
      const wasThere = shown === s.id
      const li = put(s)
      if (s.state === 'done' && !seen.has(s.id)) {
        seen.add(s.id)
        if (!wasThere && !still) await spin(li)
        await wait(HOLD)
      }
      if (nextStep(steps, seen) === s) return
    }
    ol.replaceChildren()
    shown = ''
  }

  return {
    show(next) {
      steps = next
      for (const id of seen) if (!steps.some((s) => s.id === id && s.state === 'done')) seen.delete(id)
      playing ||= play().finally(() => {
        playing = null
      })
    },
    /** A promise while the checks are being shown, null when the last one stands. */
    playing: () => playing,
  }
}
