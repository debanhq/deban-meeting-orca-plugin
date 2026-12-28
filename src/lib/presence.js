// Tells the worker when somebody uses the panel: on opening it, on bringing it back into view and on
// what is done in it. Being left on screen is not use. The worker counts from the last of these.
export const SAY_EVERY = 5_000

export function createPresence({ say, page, frame, now = () => Date.now() }) {
  let said = -Infinity
  let drawn = now()
  const used = () => {
    const at = now()
    if (at - said < SAY_EVERY) return
    said = at
    say()
  }
  for (const kind of ['pointerdown', 'keydown', 'wheel']) page?.addEventListener?.(kind, used, { capture: true, passive: true })
  /** To be called every SAY_EVERY: a frame after a long gap is a panel brought back into view. */
  function tick() {
    frame?.(() => {
      const seen = now()
      const back = seen - drawn > 3 * SAY_EVERY
      drawn = seen
      if (back) used()
    })
  }
  used()
  tick()
  return tick
}
