// ── The catalog: connectors Zod offers to add, and a live search of the MCP registry ─────────────────────────────
// Only things that work with what Zod has: programs run on this computer (npx / uvx), HTTP servers that take a token or none. A server
// that needs an OAuth sign-in in a browser is not listed here (Zod sends a token header, it does not run that flow); the registry
// search below finds those too, and says what each one wants.
//   MCP entry   { id, name, desc, cat, domain (its logo), popular, isNew, transport, command, args | url, env: [{name, hint}], headers: [{name, hint}], needs }

// a tool as the server documents it: [name, what it does, read-only?]
const T = (...rows) => rows.map(([name, description, ro]) => ({ name, description, readOnly: !!ro }))
const TOOLS = {
  filesystem: T(
    ['read_text_file', 'Read a file as text.', 1],
    ['read_media_file', 'Read an image or audio file.', 1],
    ['read_multiple_files', 'Read several files at once.', 1],
    ['list_directory', 'List the files in a folder.', 1],
    ['list_directory_with_sizes', 'List a folder with file sizes.', 1],
    ['directory_tree', 'A folder and everything under it as a tree.', 1],
    ['search_files', 'Find files by name pattern.', 1],
    ['get_file_info', 'Size, dates and type of a file.', 1],
    ['list_allowed_directories', 'Which folders this server may reach.', 1],
    ['write_file', 'Create a file or overwrite one.'],
    ['edit_file', 'Make line-based edits to a file.'],
    ['create_directory', 'Create a folder.'],
    ['move_file', 'Move or rename a file or folder.'],
  ),
  memory: T(
    ['read_graph', 'Read the whole knowledge graph.', 1],
    ['search_nodes', 'Search the graph.', 1],
    ['open_nodes', 'Open specific nodes by name.', 1],
    ['create_entities', 'Add things to remember.'],
    ['create_relations', 'Link two things.'],
    ['add_observations', 'Add facts to something known.'],
    ['delete_entities', 'Forget things.'],
    ['delete_observations', 'Remove facts.'],
    ['delete_relations', 'Remove links.'],
  ),
  fetch: T(['fetch', 'Fetch a web page and return it as text.', 1]),
  'sequential-thinking': T(['sequentialthinking', 'Think a problem through in revisable steps.', 1]),
  git: T(
    ['git_status', 'Show the working tree status.', 1],
    ['git_diff_unstaged', 'Show unstaged changes.', 1],
    ['git_diff_staged', 'Show staged changes.', 1],
    ['git_diff', 'Compare against a branch or commit.', 1],
    ['git_log', 'Show the commit history.', 1],
    ['git_show', 'Show one commit.', 1],
    ['git_branch', 'List branches.', 1],
    ['git_add', 'Stage files.'],
    ['git_commit', 'Record a commit.'],
    ['git_reset', 'Unstage everything.'],
    ['git_create_branch', 'Create a branch.'],
    ['git_checkout', 'Switch branch.'],
  ),
  time: T(
    ['get_current_time', 'The current time in a time zone.', 1],
    ['convert_time', 'Convert a time between time zones.', 1],
  ),
  sqlite: T(
    ['read_query', 'Run a SELECT query.', 1],
    ['list_tables', 'List the tables.', 1],
    ['describe_table', "Show a table's columns.", 1],
    ['write_query', 'Run an INSERT, UPDATE or DELETE.'],
    ['create_table', 'Create a table.'],
    ['append_insight', 'Add a note to the insights memo.'],
  ),
  context7: T(
    ['resolve-library-id', "Find a library's documentation id by name.", 1],
    ['get-library-docs', 'Fetch current documentation for a library.', 1],
  ),
  'brave-search': T(
    ['brave_web_search', 'Search the web.', 1],
    ['brave_local_search', 'Find local businesses and places.', 1],
    ['brave_news_search', 'Search the news.', 1],
    ['brave_image_search', 'Search for images.', 1],
    ['brave_video_search', 'Search for videos.', 1],
    ['brave_summarizer', 'Summarise search results.', 1],
  ),
  playwright: T(
    ['browser_navigate', 'Open a web address.'],
    ['browser_navigate_back', 'Go back a page.'],
    ['browser_snapshot', 'Read the page as an accessibility tree.', 1],
    ['browser_take_screenshot', 'Take a screenshot.', 1],
    ['browser_click', 'Click an element.'],
    ['browser_type', 'Type into a field.'],
    ['browser_evaluate', 'Run JavaScript on the page.'],
    ['browser_wait_for', 'Wait for text or time.', 1],
    ['browser_tabs', 'List, open or close tabs.'],
    ['browser_close', 'Close the page.'],
  ),
  github: T(
    ['search_repositories', 'Search repositories.', 1],
    ['get_file_contents', 'Read a file or folder in a repository.', 1],
    ['list_issues', "List a repository's issues.", 1],
    ['get_issue', 'Read one issue.', 1],
    ['list_pull_requests', 'List pull requests.', 1],
    ['create_issue', 'Open an issue.'],
    ['add_issue_comment', 'Comment on an issue or pull request.'],
    ['create_pull_request', 'Open a pull request.'],
    ['create_or_update_file', 'Write a file in a repository.'],
    ['push_files', 'Push several files in one commit.'],
    ['create_branch', 'Create a branch.'],
    ['fork_repository', 'Fork a repository.'],
  ),
}
const mcp = (e) => ({ type: 'mcp', transport: 'stdio', env: [], headers: [], ...e })
const MCP_CATALOG = [
  mcp({
    id: 'filesystem',
    name: 'Filesystem',
    desc: 'Read, write and search files in a folder you choose.',
    cat: 'Files & Data',
    domain: 'modelcontextprotocol.io',
    popular: true,
    command: 'npx',
    args: '-y @modelcontextprotocol/server-filesystem ~/Documents',
    needs: 'npx',
    note: 'Change the folder at the end of the arguments.',
  }),
  mcp({
    id: 'memory',
    name: 'Memory',
    desc: 'A knowledge graph the agent keeps between chats.',
    cat: 'Files & Data',
    domain: 'modelcontextprotocol.io',
    command: 'npx',
    args: '-y @modelcontextprotocol/server-memory',
    needs: 'npx',
  }),
  mcp({
    id: 'sequential-thinking',
    name: 'Sequential Thinking',
    desc: 'Work through a hard problem step by step, revising as it goes.',
    cat: 'Utilities',
    domain: 'modelcontextprotocol.io',
    command: 'npx',
    args: '-y @modelcontextprotocol/server-sequential-thinking',
    needs: 'npx',
  }),
  mcp({
    id: 'fetch',
    name: 'Fetch',
    desc: 'Fetch a web page and read it as clean text.',
    cat: 'Search & Web',
    domain: 'modelcontextprotocol.io',
    popular: true,
    command: 'uvx',
    args: 'mcp-server-fetch',
    needs: 'uvx',
  }),
  mcp({
    id: 'git',
    name: 'Git',
    desc: 'Read, search and commit in a local Git repository.',
    cat: 'Developer',
    domain: 'git-scm.com',
    command: 'uvx',
    args: 'mcp-server-git --repository .',
    needs: 'uvx',
    note: 'Point --repository at your project.',
  }),
  mcp({
    id: 'time',
    name: 'Time',
    desc: 'Current time and time-zone conversions.',
    cat: 'Utilities',
    domain: 'modelcontextprotocol.io',
    command: 'uvx',
    args: 'mcp-server-time',
    needs: 'uvx',
  }),
  mcp({
    id: 'sqlite',
    name: 'SQLite',
    desc: 'Query and explore a SQLite database file.',
    cat: 'Files & Data',
    domain: 'sqlite.org',
    command: 'uvx',
    args: 'mcp-server-sqlite --db-path ~/data.db',
    needs: 'uvx',
    note: 'Change the database path.',
  }),
  mcp({
    id: 'playwright',
    name: 'Playwright',
    desc: 'Drive a real browser: open pages, click, fill forms, take screenshots.',
    cat: 'Search & Web',
    domain: 'playwright.dev',
    popular: true,
    command: 'npx',
    args: '@playwright/mcp@latest',
    needs: 'npx',
  }),
  // Your own Chrome, signed in as you: each of these talks to a Chrome extension you install once, which hands the agent the tabs you already have open
  mcp({
    id: 'playwright-chrome',
    name: 'Playwright · your Chrome',
    desc: 'Use the Chrome you already have open, with your logins, through the Playwright MCP Bridge extension.',
    cat: 'Search & Web',
    domain: 'playwright.dev',
    popular: true,
    isNew: true,
    command: 'npx',
    args: '@playwright/mcp@latest --extension',
    needs: 'npx',
    note: 'Install the "Playwright MCP Bridge" extension from the Chrome Web Store, add this connector, then connect a tab when the extension asks.',
  }),
  mcp({
    id: 'browsermcp',
    name: 'Browser MCP',
    desc: 'Control your own browser tabs, logged in and unflagged as a bot, through the Browser MCP extension.',
    cat: 'Search & Web',
    domain: 'browsermcp.io',
    isNew: true,
    command: 'npx',
    args: '@browsermcp/mcp@latest',
    needs: 'npx',
    note: 'Install the "Browser MCP" Chrome extension, add this connector, then press Connect in the extension on the tab you want the agent to use.',
  }),
  mcp({
    id: 'browser-use',
    name: 'Browser Use',
    desc: 'An agent that browses for you: give it a task in words and it works the page. Pairs with the Browser Use extension.',
    cat: 'Search & Web',
    domain: 'browser-use.com',
    isNew: true,
    command: 'uvx',
    args: '--from browser-use[cli] browser-use --mcp',
    needs: 'uvx',
    env: [
      { name: 'OPENAI_API_KEY', hint: 'the key of the model Browser Use should think with (or ANTHROPIC_API_KEY)' },
    ],
    note: 'Install the Browser Use extension in Chrome, then add this connector with a model key.',
  }),
  mcp({
    id: 'context7',
    name: 'Context7',
    desc: 'Up-to-date documentation and code examples for any library.',
    cat: 'Developer',
    domain: 'context7.com',
    popular: true,
    isNew: true,
    command: 'npx',
    args: '-y @upstash/context7-mcp',
    needs: 'npx',
  }),
  mcp({
    id: 'deepwiki',
    name: 'DeepWiki',
    desc: 'Ask questions about any public GitHub repository.',
    cat: 'Developer',
    domain: 'deepwiki.com',
    isNew: true,
    transport: 'http',
    url: 'https://mcp.deepwiki.com/mcp',
  }),
  mcp({
    id: 'github',
    name: 'GitHub',
    desc: 'Search and manage repositories, issues and pull requests.',
    cat: 'Developer',
    domain: 'github.com',
    popular: true,
    transport: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    headers: [{ name: 'Authorization', hint: 'Bearer <a personal access token>' }],
  }),
  mcp({
    id: 'sentry',
    name: 'Sentry',
    desc: 'Look into errors, releases and performance issues.',
    cat: 'Developer',
    domain: 'sentry.io',
    command: 'npx',
    args: '-y @sentry/mcp-server',
    needs: 'npx',
    env: [{ name: 'SENTRY_ACCESS_TOKEN', hint: 'a Sentry user auth token' }],
  }),
  mcp({
    id: 'brave-search',
    name: 'Brave Search',
    desc: 'Web, news, image and local search.',
    cat: 'Search & Web',
    domain: 'brave.com',
    popular: true,
    command: 'npx',
    args: '-y @brave/brave-search-mcp-server',
    needs: 'npx',
    env: [{ name: 'BRAVE_API_KEY', hint: 'from brave.com/search/api' }],
  }),
  mcp({
    id: 'tavily',
    name: 'Tavily',
    desc: 'Search and extract the web, built for AI agents.',
    cat: 'Search & Web',
    domain: 'tavily.com',
    command: 'npx',
    args: '-y tavily-mcp@latest',
    needs: 'npx',
    env: [{ name: 'TAVILY_API_KEY', hint: 'from tavily.com' }],
  }),
  mcp({
    id: 'exa',
    name: 'Exa',
    desc: 'Meaning-based web search and page contents.',
    cat: 'Search & Web',
    domain: 'exa.ai',
    command: 'npx',
    args: '-y exa-mcp-server',
    needs: 'npx',
    env: [{ name: 'EXA_API_KEY', hint: 'from exa.ai' }],
  }),
  mcp({
    id: 'firecrawl',
    name: 'Firecrawl',
    desc: 'Crawl and scrape whole sites into clean markdown.',
    cat: 'Search & Web',
    domain: 'firecrawl.dev',
    command: 'npx',
    args: '-y firecrawl-mcp',
    needs: 'npx',
    env: [{ name: 'FIRECRAWL_API_KEY', hint: 'from firecrawl.dev' }],
  }),
  mcp({
    id: 'notion',
    name: 'Notion',
    desc: 'Search and edit your Notion pages and databases.',
    cat: 'Productivity',
    domain: 'notion.so',
    popular: true,
    command: 'npx',
    args: '-y @notionhq/notion-mcp-server',
    needs: 'npx',
    env: [{ name: 'NOTION_TOKEN', hint: 'an internal integration token (ntn_…)' }],
  }),
  mcp({
    id: 'airtable',
    name: 'Airtable',
    desc: 'Read and write records in your Airtable bases.',
    cat: 'Productivity',
    domain: 'airtable.com',
    command: 'npx',
    args: '-y airtable-mcp-server',
    needs: 'npx',
    env: [{ name: 'AIRTABLE_API_KEY', hint: 'a personal access token' }],
  }),
  mcp({
    id: 'slack',
    name: 'Slack',
    desc: 'Read channels and post messages in a workspace.',
    cat: 'Communication',
    domain: 'slack.com',
    popular: true,
    command: 'npx',
    args: '-y @modelcontextprotocol/server-slack',
    needs: 'npx',
    env: [
      { name: 'SLACK_BOT_TOKEN', hint: 'xoxb-…' },
      { name: 'SLACK_TEAM_ID', hint: 'T…' },
    ],
  }),
  mcp({
    id: 'stripe',
    name: 'Stripe',
    desc: 'Customers, invoices, payments and products.',
    cat: 'Finance',
    domain: 'stripe.com',
    command: 'npx',
    args: '-y @stripe/mcp --tools=all',
    needs: 'npx',
    env: [{ name: 'STRIPE_SECRET_KEY', hint: 'a restricted key (rk_…) is safest' }],
  }),
  mcp({
    id: 'supabase',
    name: 'Supabase',
    desc: 'Manage projects, tables and run SQL on Supabase.',
    cat: 'Databases',
    domain: 'supabase.com',
    popular: true,
    command: 'npx',
    args: '-y @supabase/mcp-server-supabase@latest',
    needs: 'npx',
    env: [{ name: 'SUPABASE_ACCESS_TOKEN', hint: 'a personal access token' }],
  }),
  mcp({
    id: 'postgres',
    name: 'PostgreSQL',
    desc: 'Read-only SQL queries against a Postgres database.',
    cat: 'Databases',
    domain: 'postgresql.org',
    command: 'npx',
    args: '-y @modelcontextprotocol/server-postgres postgresql://localhost/mydb',
    needs: 'npx',
    note: 'Put your connection string at the end of the arguments.',
  }),
  mcp({
    id: 'figma',
    name: 'Figma',
    desc: 'Read designs, layers and styles from Figma files.',
    cat: 'Design',
    domain: 'figma.com',
    command: 'npx',
    args: '-y figma-developer-mcp --stdio',
    needs: 'npx',
    env: [{ name: 'FIGMA_API_KEY', hint: 'a personal access token' }],
  }),
  mcp({
    id: 'huggingface',
    name: 'Hugging Face',
    desc: 'Search models, datasets and Spaces on the Hub.',
    cat: 'Developer',
    domain: 'huggingface.co',
    isNew: true,
    transport: 'http',
    url: 'https://huggingface.co/mcp',
    headers: [{ name: 'Authorization', hint: 'Bearer <hf_… token> (optional)' }],
  }),
]

for (const e of MCP_CATALOG) if (TOOLS[e.id]) e.tools = TOOLS[e.id]

// Names the person already has, so a card shows "added": a server by its address or its command line
export const catalogState = (servers) => {
  const have = new Set()
  for (const s of servers) {
    if (s.url) have.add(String(s.url).replace(/\/$/, ''))
    if (s.command) have.add(`${s.command} ${(s.args || []).join(' ')}`.trim())
    have.add(String(s.name || '').toLowerCase())
  }
  const mcpHas = (e) =>
    (e.url && have.has(e.url.replace(/\/$/, ''))) ||
    (e.command && have.has(`${e.command} ${e.args}`.trim())) ||
    have.has(e.name.toLowerCase())
  return { mcp: MCP_CATALOG.map((e) => ({ ...e, added: mcpHas(e) })), source: 'built-in' }
}

// The live search of the official MCP registry: what any server asks for (a command to run, an address, a key) comes back with it
const cache = new Map()
export async function searchRegistry(q, limit = 24) {
  q = String(q || '')
    .trim()
    .slice(0, 80)
  if (q.length < 2) return []
  const hit = cache.get(q)
  if (hit && Date.now() - hit.at < 5 * 60000) return hit.rows
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), 8000)
  try {
    const r = await fetch(
      `https://registry.modelcontextprotocol.io/v0/servers?limit=${limit}&search=${encodeURIComponent(q)}`,
      { signal: ctl.signal, headers: { accept: 'application/json' } },
    )
    if (!r.ok) throw new Error(`the registry answered ${r.status}`)
    const j = await r.json()
    const rows = (j.servers || [])
      .map((x) => x.server)
      .filter(Boolean)
      .map((s) => {
        const remote =
          (s.remotes || []).find((x) => x.type === 'streamable-http') || (s.remotes || []).find((x) => x.type === 'sse')
        const pkg = (s.packages || []).find(
          (p) => ['npm', 'pypi'].includes(p.registryType) && (!p.transport || p.transport.type === 'stdio'),
        )
        const name = String(s.name || '')
          .split('/')
          .pop()
        const repo = s.repository?.url ? s.repository.url : ''
        const domain = (() => {
          try {
            const u = new URL(s.websiteUrl || repo || remote?.url || '')
            return u.hostname
          } catch {
            return ''
          }
        })()
        const base = {
          type: 'mcp',
          id: `reg:${s.name}`,
          name: name
            .replace(/[-_]/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase())
            .slice(0, 48),
          desc: String(s.description || '').slice(0, 200),
          cat: 'Registry',
          domain,
          registry: true,
        }
        if (remote)
          return {
            ...base,
            transport: remote.type === 'sse' ? 'sse' : 'http',
            url: remote.url,
            headers: (remote.headers || [])
              .filter((h) => h.name)
              .map((h) => ({ name: h.name, hint: h.description || '' })),
          }
        if (pkg)
          return {
            ...base,
            transport: 'stdio',
            command: pkg.registryType === 'npm' ? 'npx' : 'uvx',
            args:
              (pkg.registryType === 'npm' ? '-y ' : '') +
              pkg.identifier +
              (pkg.version && pkg.registryType === 'npm' ? '' : ''),
            needs: pkg.registryType === 'npm' ? 'npx' : 'uvx',
            env: (pkg.environmentVariables || [])
              .filter((v) => v.name)
              .map((v) => ({ name: v.name, hint: v.description || '' })),
          }
        return null
      })
      .filter(Boolean)
    cache.set(q, { at: Date.now(), rows })
    if (cache.size > 40) cache.delete(cache.keys().next().value)
    return rows
  } finally {
    clearTimeout(t)
  }
}
