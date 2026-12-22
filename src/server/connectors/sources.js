// ── Where a connector comes from: one pasted line becomes a connector config ───────────────────────────────────────────
// A connector (an MCP server, with or without `ui://` screens) can be hosted three ways, and the person pastes whichever they have:
//   GitHub        github.com/owner/repo, github:owner/repo#ref, owner/repo@ref  -> run from the repository with bunx (stdio)
//   a command     npx -y pkg, bunx pkg, node/bun/python script, docker run ...    -> run on this computer (stdio)
//   a server URL  https://apps.example.com/mcp (Dokploy, Docker, a VPS, a tunnel)   -> Streamable HTTP, with an optional token
// GitHub Pages is static files only, so it cannot run an MCP server; a page at *.github.io is treated as a plain URL.
// This file only turns text into a config ({ name, transport, command, args | url, headers, source, meta }); saving and
// connecting stay in mcp-client.js, so nothing here runs anything.

const GH = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^/\s]+))?\/?$/i
const GH_SHORT = /^github:([\w.-]+)\/([\w.-]+?)(?:[#@]([\w./-]+))?$/i
const OWNER_REPO = /^([\w.-]+)\/([\w.-]+?)@([\w./-]+)$/

const words = (s) =>
  String(s)
    .match(/"[^"]*"|'[^']*'|\S+/g)
    ?.map((a) => a.replace(/^["']|["']$/g, '')) || []
const nice = (s) =>
  String(s || '')
    .replace(/^zod-|^mcp-|-mcp$|-server$/gi, '')
    .replace(/[-_.]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase()) || 'App'

export function fromLink(input, { token = '' } = {}) {
  const text = String(input || '').trim()
  if (!text) throw new Error('paste a GitHub link, a command, or the address of a running server')

  // GitHub: owner/repo, optionally a branch or tag
  const gh = text.match(GH) || text.match(GH_SHORT) || text.match(OWNER_REPO)
  if (gh) {
    const [, owner, repo, ref] = gh
    const spec = `github:${owner}/${repo}${ref ? `#${ref}` : ''}`
    return {
      name: nice(repo),
      transport: 'stdio',
      command: 'bunx',
      args: [spec],
      env: token ? { GITHUB_TOKEN: token } : {},
      source: `https://github.com/${owner}/${repo}${ref ? `/tree/${ref}` : ''}`,
      meta: { by: owner, website: `https://github.com/${owner}/${repo}` },
    }
  }

  // an address: a server somebody hosts (Dokploy, Docker, a VPS)
  if (/^https?:\/\//i.test(text)) {
    let u
    try {
      u = new URL(text)
    } catch {
      throw new Error('that address is not valid')
    }
    const plain = /^[\d.]+$|^\[|^localhost$/.test(u.hostname) // an IP address or localhost has no name to cut a suffix from
    const name = nice(plain ? u.hostname : u.hostname.split('.').slice(0, -1).join(' ') || u.hostname)
    return {
      name,
      transport: /\/sse\/?$/i.test(u.pathname) ? 'sse' : 'http',
      url: u.toString(),
      headers: token ? { authorization: /^bearer /i.test(token) ? token : `Bearer ${token}` } : {},
      source: u.origin,
      meta: { website: u.origin },
    }
  }

  // a command line: npx / bunx / docker / a script
  const parts = words(text)
  const [command, ...args] = parts
  if (!command) throw new Error('nothing to run')
  if (!/^[\w./-]+$/.test(command)) throw new Error(`"${command}" is not a command Zod can start`)
  if (command === 'docker' && args[0] === 'run' && !args.includes('-i') && !args.includes('--interactive'))
    args.splice(1, 0, '-i', '--rm') // a stdio server in a container needs stdin open
  const last = args.filter((a) => !a.startsWith('-')).pop() || command
  return {
    name: nice(
      last
        .split('/')
        .pop()
        .split(':')[0]
        .replace(/\.[cm]?[jt]s$/, ''),
    ),
    transport: 'stdio',
    command,
    args,
    env: token ? { API_TOKEN: token } : {},
    source: `command:${command}`,
    meta: {},
  }
}

// The MCP App side: which tools point at a `ui://` page, and who may call a tool (the model, the page, or both).
// ext-apps: tool._meta.ui = { resourceUri, visibility: ['model','app'] }  (older servers: _meta['ui/resourceUri']).
export const UI_MIME = 'text/html;profile=mcp-app'
// what Zod tells every server about itself: that it can show MCP Apps pages
export const clientCaps = () => ({
  extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [UI_MIME] } },
})
export const uiOfTool = (tool) => {
  const m = tool?._meta || {}
  const uri = m.ui?.resourceUri || m['ui/resourceUri'] || ''
  const vis = Array.isArray(m.ui?.visibility) && m.ui.visibility.length ? m.ui.visibility : ['model', 'app']
  return { uri: /^ui:\/\//.test(uri) ? uri : '', model: vis.includes('model'), app: vis.includes('app') }
}
