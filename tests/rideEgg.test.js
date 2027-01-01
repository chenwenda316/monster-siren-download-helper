import test from 'node:test'
import assert from 'node:assert/strict'
import { createRideTrigger } from '../web/rideEgg.js'

test('the logo unlocks on the fifth tap within three seconds and then resets', () => {
  const tap = createRideTrigger()
  assert.deepEqual([0, 200, 500, 900, 3000, 3100].map(t => tap(t)),
    [false, false, false, false, true, false])
})

test('the deadline is measured from the first tap and a late tap starts a fresh sequence', () => {
  const tap = createRideTrigger()
  assert.deepEqual([0, 900, 1800, 2700, 3001, 3200, 3400, 3600, 3800].map(t => tap(t)),
    [false, false, false, false, false, false, false, false, true])
})
