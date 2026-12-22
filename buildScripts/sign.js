// Zod Agent — macOS code signing + notarization.
// Run AFTER `bunx electrobun build` (which produces the .app bundle).
//
// Env:
//   APP_PATH              path to the .app (default: auto-discover under
//                         dist-desktop/ artifacts/ build/)
//   APPLE_SIGN_IDENTITY   "Developer ID Application: Name (TEAMID)".
//                         If empty -> ad-hoc sign (`-`), for LOCAL dev only.
//   ENTITLEMENTS          path to an entitlements plist (optional)
//   APPLE_ID              Apple ID email (notarization)
//   APPLE_PASSWORD        app-specific password (notarization)
//   APPLE_TEAM_ID         Apple Developer Team ID (notarization)
//   APPLE_KEYCHAIN_PROFILE  notarytool keychain profile (alternative to above)
//
// Usage:
//   bun run sign                       # sign (ad-hoc if no identity)
//   APPLE_SIGN_IDENTITY="..." bun run sign --notarize
//   APP_PATH=dist/Zod\ Agent.app bun run sign --notarize

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { $ } from 'bun'
import { findAppBundle } from './lib/find-app.js'

// Code signing + notarization are macOS-only. On Linux/Windows there is no
// .app bundle or codesign tool, so skip silently and let the desktop script
// chain continue (the bundle is already built by `bunx electrobun build`).
if (process.platform !== 'darwin') {
  console.log('skipping codesign/notarization (not macOS)')
  process.exit(0)
}

// The hardened-runtime entitlements sit next to this script, with the rest of the desktop packaging.
const DEFAULT_ENTITLEMENTS = join(import.meta.dir, 'entitlements.plist')

const notarize = process.argv.includes('--notarize')

const app = findAppBundle()
console.log('signing:', app)

const identity = process.env.APPLE_SIGN_IDENTITY || '-'
const entitlementsPath = process.env.ENTITLEMENTS || (existsSync(DEFAULT_ENTITLEMENTS) ? DEFAULT_ENTITLEMENTS : '')
const entitlements = entitlementsPath ? ['--entitlements', entitlementsPath] : []

// Deep-sign with the hardened runtime (required for notarization).
await $`codesign --force --deep --options runtime --timestamp ${entitlements} --sign ${identity} ${app}`
console.log('✓ codesigned')

const verify = await $`codesign --verify --deep --strict --verbose=2 ${app}`.quiet()
console.log('✓ verified:', verify.stdout.toString().trim() || app)

if (notarize) {
  const id = process.env.APPLE_ID
  const pwd = process.env.APPLE_PASSWORD
  const team = process.env.APPLE_TEAM_ID
  const profile = process.env.APPLE_KEYCHAIN_PROFILE
  if (!profile && !(id && pwd)) {
    console.log('warning: no APPLE_* credentials set - skipping notarization')
    process.exit(0)
  }

  // Zip for upload (notarytool requires a flat archive).
  const zip = `${app}.zip`
  await $`ditto -c -k --keepParent ${app} ${zip}`

  console.log('→ submitting to Apple notary service (this can take a few minutes)...')
  const submitArgs = ['xcrun', 'notarytool', 'submit', zip, '--wait']
  if (profile) submitArgs.push('--keychain-profile', profile)
  else submitArgs.push('--apple-id', id, '--password', pwd, '--team-id', team)
  const res = await $`${submitArgs}`.text()
  console.log(res)
  if (/status:\s*Accepted/i.test(res)) {
    await $`xcrun stapler staple ${app}`
    console.log('✓ notarized + stapled')
  } else {
    throw new Error('Notarization failed — see log above')
  }
}

console.log('done.')
