import { afterEach, describe, expect, test } from 'bun:test'
import { appWindowRoute, windowControls } from '../../src/server/hub/app-window.js'

afterEach(() => {
  windowControls.show = null
  windowControls.restart = null
})

describe('the app window and the browser', () => {
  test('mode says whether there is a window to bring forward', async () => {
    expect(await appWindowRoute(['app', 'mode'], 'GET')).toEqual({ desktop: false }) // a plain web server
    windowControls.show = () => {}
    expect(await appWindowRoute(['app', 'mode'], 'GET')).toEqual({ desktop: true })
  })
  test('show-window brings the window forward, from this computer only', async () => {
    let shown = 0
    windowControls.show = () => shown++
    expect(await appWindowRoute(['app', 'show-window'], 'POST')).toEqual({ ok: true })
    expect(shown).toBe(1)
    const refused = await appWindowRoute(['app', 'show-window'], 'POST', true)
    expect(refused.ok).toBe(false)
    expect(shown).toBe(1)
  })
  test('with no window it says so, and other requests are not this route', async () => {
    expect((await appWindowRoute(['app', 'show-window'], 'POST')).ok).toBe(false)
    expect(await appWindowRoute(['app', 'nope'], 'GET')).toBe(null)
    expect(await appWindowRoute(['app', 'show-window'], 'GET')).toBe(null)
  })
})

describe('restarting the whole app', () => {
  test('restarts from this computer when the app can start itself again', async () => {
    let n = 0
    windowControls.restart = () => ++n > 0
    expect(await appWindowRoute(['app', 'restart'], 'POST')).toEqual({ ok: true })
    expect(n).toBe(1)
    expect((await appWindowRoute(['app', 'restart'], 'POST', true)).ok).toBe(false) // not for a request from elsewhere
    expect(n).toBe(1)
    windowControls.restart = null
  })
  test('says so when this copy cannot restart itself (a dev run)', async () => {
    windowControls.restart = () => false
    expect((await appWindowRoute(['app', 'restart'], 'POST')).error).toContain('not an installed app')
    windowControls.restart = null
    expect((await appWindowRoute(['app', 'restart'], 'POST')).ok).toBe(false)
    expect(await appWindowRoute(['app', 'restart'], 'GET')).toBe(null)
  })
})
