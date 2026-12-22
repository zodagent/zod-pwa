import { st } from './appState.js'

/* ---------- Operations ---------- */
Object.assign(st, { opTab: 'Overview', opF: 'All', opQ: '' })

if (!st.proposals)
  st.proposals = [
    {
      id: 'lp1',
      title: 'Save “restart the staging server” as a routine',
      why: 'You asked for this 3 times this week.',
      s: 'open',
    },
    {
      id: 'lp2',
      title: 'Let the briefing include unread Slack mentions',
      why: 'You opened Slack right after the last 4 briefings.',
      s: 'open',
    },
    {
      id: 'lp3',
      title: 'Ask before deleting in ~/notes',
      why: 'A delete was allowed once and then undone.',
      s: 'open',
    },
  ]

if (!st.lessons)
  st.lessons = [
    'Never guess a figure that can be read from a tool.',
    'Staging is deployed first, production only after a typed confirmation.',
    'Connector “Slack” needs a fresh sign-in every 30 days.',
  ]

Object.assign(st, { libTab: 'Agents', libQ: '' })
