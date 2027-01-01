// One sequence lasts three seconds from the first tap, even if clicks are spaced out.
export function createRideTrigger() {
  let count = 0, first = 0
  return (now = performance.now()) => {
    if (!count || now - first > 3000) {
      first = now
      count = 0
    }
    if (++count < 5) return false
    count = 0
    return true
  }
}
