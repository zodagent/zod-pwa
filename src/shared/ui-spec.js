// The components Jev can compose in the chat, and the check every spec passes before it is drawn. Jev does not write free-form UI: it picks a component
// from this catalog and fills its props, and anything that does not fit the schema is dropped (the chat then says it in plain words instead).
//
//   form   questions to the person (up to 12, in sections): each field is a text, a long text, a number, a yes/no, one choice, several choices, a slider,
//          a rating, a date or a time; the answers go back as one message
//   data   the person's own data, shown: a source (what is counted) and a view (stats, bars, a table or a list)

export const FIELD_TYPES = {
  text: 'A short answer in words: a name, a title, a place, a sentence.',
  longtext: 'A long answer: a description, a story, feedback, notes, a message.',
  number: 'A number: how many, how much, an age, an amount.',
  yesno: 'A yes or no question.',
  choice: 'Exactly one pick from a few named options.',
  multi: 'Any number of picks from a few named options.',
  slider: 'A number on a scale from a low to a high end.',
  rating: 'A rating from one to five (stars).',
  date: 'A day: a date, a deadline, a birthday.',
  time: 'A time of day.',
}

export const SOURCES = {
  'usage.weekday': 'Messages by day of the week.',
  'usage.chats': 'The chats with the most messages.',
  'usage.daily': 'Messages for each of the last 30 days, in order of date.',
  'usage.hours': 'Messages by hour of the day.',
  'usage.heat': 'Every day of the last half year: how busy each one was.',
  'chats.recent': 'The latest chats, newest first, with how many messages each has.',
  'routines.status': 'The routines counted: how many are on, off or failing.',
  'routines.list': 'Each routine: on or off, failing or not, and when it last ran.',
  'connectors.tools': 'The tools each connected app gives.',
  'connectors.list': 'Each connected app: connected or not, and how many tools.',
  'notifications.levels': 'Notifications counted: unread, warnings, failures, waiting for you.',
  rows: 'Values the assistant collected itself, given with the data (not one of the app\u2019s own).',
}

export const VIEWS = {
  stats: 'A few big numbers side by side.',
  bars: 'One stripe as wide as each value, with a colour for each (shares of a whole).',
  ranked: 'Horizontal bars, longest first, each with its name and value (a ranking).',
  columns: 'Vertical columns side by side (values in order, such as days or hours).',
  line: 'A line over time or order, with the high point marked (a trend).',
  heat: 'A calendar heat map, one square for each day, darker when busier.',
  table: 'A short table: a name and a value on each line, with a status mark.',
  list: 'A plain list of names.',
}

export const KINDS = {
  form: 'Ask the person one or more questions and take their answers.',
  data: "Show the person's own data: what is counted and how it is drawn.",
  dashboard: "Show several views of the person's own data at once, each with its own source and way of drawing.",
}

const clip = (s, n) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : d)

/** One field, checked: its id, label and type, and the options or the scale its type needs. Returns null when it cannot be drawn. */
function field(f, i) {
  if (!f || typeof f !== 'object' || !FIELD_TYPES[f.type]) return null
  const label = clip(f.label, 90)
  if (!label) return null
  const out = { id: clip(f.id, 24) || `f${i + 1}`, label, type: f.type }
  if (clip(f.section, 60)) out.section = clip(f.section, 60) // the heading above this field and the ones after it
  if (f.type === 'choice' || f.type === 'multi') {
    const options = [
      ...new Set((Array.isArray(f.options) ? f.options : []).map((o) => clip(o, 40)).filter(Boolean)),
    ].slice(0, 8)
    if (options.length < 2) return null
    out.options = options
  }
  if (f.type === 'slider') {
    const min = num(f.min, 0)
    let max = num(f.max, 10)
    if (max <= min) max = min + 10
    Object.assign(out, { min, max, step: Math.max(1e-6, num(f.step, 1)) })
  }
  return out
}

/** A spec as the chat will draw it, or null when it is not one the catalog allows. */
export function validateSpec(spec) {
  if (!spec || typeof spec !== 'object') return null
  const title = clip(spec.title, 90)
  if (spec.kind === 'form') {
    const fields = (Array.isArray(spec.fields) ? spec.fields : []).slice(0, 12).map(field).filter(Boolean)
    if (!fields.length) return null
    return { kind: 'form', title: title || 'A few questions', fields, submit: clip(spec.submit, 24) || 'Send' }
  }
  if (spec.kind === 'data') {
    if (!SOURCES[spec.source]) return null
    const out = {
      kind: 'data',
      title: title || SOURCES[spec.source].replace(/\.$/, ''),
      source: spec.source,
      view: VIEWS[spec.view] ? spec.view : 'bars',
    }
    if (spec.source === 'rows') {
      // the values travel with the spec: a label and a number (and a few words) each
      const rows = (Array.isArray(spec.rows) ? spec.rows : [])
        .slice(0, 30)
        .map((r) => ({
          label: clip(r?.label, 60),
          value: num(r?.value, NaN),
          ...(r?.text ? { text: clip(r.text, 40) } : {}),
        }))
        .filter((r) => r.label && Number.isFinite(r.value))
      if (!rows.length) return null
      out.rows = rows
    }
    return out
  }
  if (spec.kind === 'dashboard') {
    // several views of the person's data in one component: each part is a data view of its own (a heading, a source, a view)
    const panels = (Array.isArray(spec.panels) ? spec.panels : [])
      .slice(0, 6)
      .map((p) => (p?.source === 'rows' ? null : validateSpec({ ...p, kind: 'data' })))
      .filter(Boolean)
    return panels.length >= 2 ? { kind: 'dashboard', title: title || 'Your data', panels } : null
  }
  return null
}

/** The answers of a form as the one message sent back: "Title: label value, label value". */
export function answersText(spec, values) {
  const say = (f) => {
    const v = values[f.id]
    if (f.type === 'yesno') return v === true ? 'yes' : v === false ? 'no' : 'no answer'
    if (f.type === 'multi') return Array.isArray(v) && v.length ? v.join(', ') : 'none'
    return v === undefined || v === '' ? 'no answer' : String(v)
  }
  return `${spec.title}: ${spec.fields.map((f) => `${f.label} ${say(f)}`).join('; ')}`
}
