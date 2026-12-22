import type { ElectrobunConfig } from 'electrobun'

export default {
  app: {
    name: 'Zod Agent',
    identifier: 'dev.zodagent.app',
    version: '3.3.1',
    description: 'Zod Agent — a web UI + built-in OS tools, packaged as a native desktop app.',
  },
  build: {
    bun: {
      entrypoint: 'src/server/shell.js',
      naming: 'index.js',
    },
    views: {
      mainview: {
        entrypoint: 'src/server/desktop/electrobun-webview-bridge.js',
      },
    },
    copy: {
      'dist-desktop': 'views/mainview/',
      'README.md': 'README.md',
      // the system tray icon (desktop/tray.js reads views://tray/icon.png, iconTemplate.png on macOS and icon.ico on Windows)
      'src/client/assets/branding/tray-color.png': 'views/tray/icon.png',
      'src/client/assets/branding/tray-template.png': 'views/tray/iconTemplate.png',
      'src/client/assets/branding/tray.ico': 'views/tray/icon.ico',
    },
    mac: {
      bundleCEF: false,
      icons: 'src/client/assets/branding/icon.iconset',
    },
    linux: {
      // Use Chromium (CEF) instead of the system WebKitGTK for the webview.
      // WebKitGTK is dramatically slower than Chromium for a heavy Alpine SPA
      // (this is why the app felt sluggish on Linux vs a normal browser). CEF is
      // the larger download but gives desktop-consistent, browser-fast rendering.
      bundleCEF: true,
      defaultRenderer: 'cef',
      chromiumFlags: {
        // ElectroBun defaults to --disable-gpu; re-enable hardware compositing.
        'disable-gpu': false,
        'enable-unsafe-swiftshader': true,
        'disable-background-timer-throttling': true,
        'disable-backgrounding-occluded-windows': true,
        'disable-renderer-backgrounding': true,
        // Voice input: CEF denies getUserMedia by default (there is no permission prompt UI in this shell),
        // so accept the microphone request instead of failing with "blocked".
        'use-fake-ui-for-media-stream': true,
        // Fix stack smashing in CEF helper processes (chromiumembedded/cef#3912).
        'change-stack-guard-on-fork': 'disable',
      },
      icon: 'src/client/assets/branding/icon-256.png',
    },
    win: {
      bundleCEF: false,
      icon: 'src/client/assets/branding/icon.ico',
    },
  },
  release: {
    baseUrl: 'https://github.com/zodagent/zod-releases/releases/latest/download/',
  },
  scripts: {
    postBuild: 'buildScripts/postbuild.mjs',
  },
} satisfies ElectrobunConfig
