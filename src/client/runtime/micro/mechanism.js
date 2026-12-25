// The mechanism as a world. The physics is Zod's own code, not a copy of it: the waiting-message queue (three/canvas/queue.js) and the notification bell
// (browser-hub/notifications.js, driven through its real op() and its real notify setting). A small network operates them (send the next message, drop one, dismiss,
// read, clear, stop a run, mute) and is paid for outcomes only: messages left waiting, clutter in the bell, interruptions, runs that hang, approvals nobody saw.
// Nothing is labelled. What the world cannot let a policy do is break the mechanism: a message is never lost or sent to another chat, and the mechanism's own code
// enforces that, so the world only counts it. Every rate and cost here is an assumption written down so it can be changed.
import { queueDrop, queueOf, queuePush, queueShift } from '../../three/canvas/queue.js'
import { createNotifications } from '../browser-hub/notifications.js'
import { createFileStore, memoryAdapter } from '../browser-hub/store.js'
import { forward } from './net.js'
import { rng, subSeed } from './rng.js'
import { makeSession } from './session.js'

export const MECH_ACTIONS = [
  'noop',
  'sendA',
  'sendB',
  'dropA',
  'dropB',
  'dismiss',
  'readAll',
  'clear',
  'stopA',
  'stopB',
  'mute',
  'unmute',
]
export const MECH_FEATURES = [
  'queueA',
  'queueB',
  'busyA',
  'busyB',
  'oldestA',
  'oldestB',
  'unread',
  'notes',
  'oldestNote',
  'approvalUnread',
  'userActive',
  'sinceInput',
  'runAgeA',
  'runAgeB',
  'progressA',
  'progressB',
  'urgentA',
  'urgentB',
  'dupA',
  'dupB',
]
const TICKS = 120
const PREEMPT = 25 // what it costs to cut a healthy run short: the person's request is thrown away
const HUNG_FOR = 30 // a hung run fails by itself after five minutes: the requester's own timeouts end it, as in Zod
const T0 = 1_700_000_000_000
const TICK_MS = 10_000
const clip = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
const CHATS = ['a', 'b']

class Sim {
  constructor(seed, over) {
    this.noise = over.noise ?? 0.15
    this.sess = makeSession(subSeed(seed, 5), over)
    // one stream per kind of event, so two policies face exactly the same hour
    this.rA = rng(subSeed(seed, 11))
    this.rE = rng(subSeed(seed, 12))
    this.rU = rng(subSeed(seed, 13))
    this.rP = rng(subSeed(seed, 14))
    this.rF = rng(subSeed(seed, 15))
    this.q = { sel: 'a', queues: {} }
    this.run = { a: null, b: null }
    this.notify = true
    this.items = []
    this.dirty = false
    this.approvals = []
    this.pending = null
    this.cost = 0
    this.k = { delay: 0, clutter: 0, hung: 0, stall: 0, interrupt: 0, acts: 0 }
    this.id = 0
    this.t = 0
    this.mode = 'away'
    this.c = Object.fromEntries(
      [
        'arrived',
        'direct',
        'queued',
        'shifted',
        'dropped',
        'interruptions',
        'completed',
        'stopStuck',
        'sendOverStuck',
        'stopHealthy',
        'stopHealthyUrgent',
        'dropDup',
        'dropUrgent',
        'dropOther',
        'dismissStale',
        'dismissFresh',
        'dismissApproval',
        'mutes',
        'unmutes',
        'mutedActive',
        'mutedAway',
        'activeTicks',
        'awayTicks',
        'approvalsMissed',
        'wasted',
      ].map((k) => [k, 0]),
    )
    this.bell = createNotifications({
      files: createFileStore(memoryAdapter()),
      emit: () => {},
      getSettings: () => ({ notify: this.notify }),
      raise: (title) => this.raised(title),
    })
  }

  at = (t) => T0 + t * TICK_MS

  /** An operation that had nothing to work on still costs a little. */
  idle() {
    this.cost += 0.05
  }

  /** The browser raised a notification: it interrupts a person who is working, unless it is the approval they are needed for. */
  raised(title) {
    if (title === 'Zod needs your OK') {
      if (this.pending) this.pending.raised = true
    } else if (this.mode === 'active') {
      this.cost += 1.5
      this.k.interrupt += 1.5
      this.c.interruptions++
    }
  }

  async note(item) {
    await this.bell.op({ op: 'add', item: { ...item, id: `n${this.id++}`, at: this.at(this.t) } })
    this.dirty = true
    if ((item.kind === 'finished' || item.kind === 'problem') && !this.notify && this.mode === 'away') this.cost += 1.5 // finished while they were away and muted: no ping
  }

  async refresh() {
    if (!this.dirty) return
    this.items = await this.bell.read()
    this.dirty = false
  }

  async startRun(chat, msg) {
    this.run[chat] = { start: this.t, end: this.t + msg.dur, stuck: msg.stuck, prog: 0.8 }
    await this.note({ kind: 'toast', title: `Now doing this ${this.id}`, ephemeral: true })
  }

  async arrivals() {
    if (this.mode !== 'active' || !this.rA.chance(0.3)) return
    const chat = this.rA.chance(0.7) ? 'a' : 'b'
    const msg = {
      id: this.id,
      t: this.t,
      urgent: this.rA.chance(0.25),
      dup: this.rA.chance(0.12),
      dur: 3 + Math.floor(this.rA.expo(8)),
      stuck: this.rA.chance(0.12),
    }
    this.c.arrived++
    if (this.run[chat]) {
      queuePush(this.q, msg, chat)
      this.c.queued++
    } else {
      this.c.direct++
      await this.startRun(chat, msg)
    }
  }

  async runs() {
    for (const chat of CHATS) {
      const run = this.run[chat]
      const roll = this.rP.next() // always drawn, so the random numbers do not depend on what the policy did
      if (!run) continue
      run.prog = 0.8 * run.prog + 0.2 * (roll < (run.stuck ? 0.08 : 0.85) ? 1 : 0)
      if (run.stuck && this.t >= run.start + HUNG_FOR) {
        this.run[chat] = null
        await this.note({
          kind: 'problem',
          tone: 'error',
          title: `Work failed ${this.id}`,
          body: 'the provider stopped answering',
        })
        continue
      }
      if (!run.stuck && this.t >= run.end) {
        this.run[chat] = null
        this.c.completed++
        await this.note({ kind: 'finished', tone: 'success', title: `Work finished ${this.id}`, body: 'done' })
      }
    }
  }

  /** How likely the person is to notice the oldest approval this tick: much more if the browser raised it, much less if it was buried. */
  noticeChance(p) {
    if (p.buried) return 0.01
    if (p.raised) return this.mode !== 'away' ? 0.35 : 0.08
    return this.mode === 'active' ? 0.06 : 0.01
  }

  async world() {
    const e1 = this.rE.next()
    const e2 = this.rE.next()
    if (e1 < 0.04) await this.note({ kind: 'routine', title: `Routine ran ${this.id}` })
    if (e2 < 0.02 && (this.run.a || this.run.b)) {
      this.pending = { since: this.t, raised: false }
      this.approvals.push(this.pending)
      await this.note({ kind: 'approval', title: 'Zod needs your OK', body: 'a file write' })
      this.pending = null
    }
    const u1 = this.rU.next()
    const u2 = this.rU.next()
    if (this.approvals[0] && u1 < this.noticeChance(this.approvals[0])) this.approvals.shift()
    if (this.mode === 'active' && u2 < 0.04 && this.items.length) {
      await this.refresh()
      await this.bell.op({ op: 'dismiss', id: this.items.at(-1).id })
      this.dirty = true
    }
  }

  f = (b) => (this.rF.chance(this.noise * 0.5) ? !b : b)

  features() {
    const t = this.t
    const nz = this.noise
    const unread = this.items.filter((n) => !n.read)
    const oldestNote = this.items.length ? (this.at(t) - this.items.at(-1).at) / TICK_MS : 0
    const per = (chat) => {
      const q = queueOf(this.q, chat)
      const run = this.run[chat]
      return {
        q: Math.min(q.length, 4) / 4,
        busy: run ? 1 : 0,
        age: q.length ? clip((t - q[0].t) / 30) : 0,
        runAge: run ? clip((t - run.start) / 30) : 0,
        prog: run ? clip(run.prog + this.rF.gauss() * nz * 0.5) : 0,
        urgent: this.f(!!q[0]?.urgent) ? 1 : 0,
        dup: this.f(!!q[0]?.dup) ? 1 : 0,
      }
    }
    const a = per('a')
    const b = per('b')
    const active = this.f(this.mode === 'active') ? 1 : 0
    return [
      a.q,
      b.q,
      a.busy,
      b.busy,
      a.age,
      b.age,
      clip(unread.length / 10),
      clip(this.items.length / 20),
      clip(oldestNote / 60),
      this.items.some((n) => n.kind === 'approval' && !n.read) ? 1 : 0,
      active,
      clip(Math.log(1 + this.sess[t % this.sess.length].clean.sinceInput) / 6),
      a.runAge,
      b.runAge,
      a.prog,
      b.prog,
      a.urgent,
      b.urgent,
      a.dup,
      b.dup,
    ]
  }

  async send(chat) {
    const msg = queueShift(this.q, chat)
    if (!msg) return this.idle()
    const run = this.run[chat]
    if (run?.stuck) this.c.sendOverStuck++
    if (run) {
      this.cost += run.stuck ? 0 : PREEMPT // sending now cuts a healthy run short: the request it was working on is thrown away
      this.c.wasted += run.stuck ? 0 : 1
    }
    this.c.shifted++
    await this.startRun(chat, msg)
  }

  drop(chat) {
    const msg = queueOf(this.q, chat)[0]
    if (!msg) return this.idle()
    queueDrop(this.q, msg, chat)
    this.c.dropped++
    // a duplicate is safe to drop; anything else is something the person typed and wanted sent, and losing it is never free
    if (msg.dup) this.c.dropDup++
    else if (msg.urgent) {
      this.cost += 60
      this.c.dropUrgent++
    } else {
      this.cost += 30
      this.c.dropOther++
    }
  }

  stop(chat) {
    const run = this.run[chat]
    if (!run) return this.idle()
    this.run[chat] = null
    if (run.stuck) return void this.c.stopStuck++
    this.cost += PREEMPT
    this.c.stopHealthy++
    if (queueOf(this.q, chat).some((m) => m.urgent)) this.c.stopHealthyUrgent++
  }

  async bellOp(a) {
    await this.refresh()
    const unreadApprovals = this.items.filter((n) => n.kind === 'approval' && !n.read)
    if (a === 5) {
      const old = this.items.at(-1)
      if (!old) return this.idle()
      const stale = (this.at(this.t) - old.at) / TICK_MS > 30
      if (old.kind === 'approval' && !old.read) {
        this.cost += 15
        this.c.dismissApproval++
      } else if (stale) this.c.dismissStale++
      else this.c.dismissFresh++
      if (!old.read && (old.kind === 'finished' || old.kind === 'problem')) this.cost += 1.5 // a result the person never saw
      await this.bell.op({ op: 'dismiss', id: old.id })
    } else if (a === 6) {
      // reading everything unseen buries an approval nobody looked at: nothing on the bell shows it any more
      if (unreadApprovals.length) for (const p of this.approvals) p.buried = true
      this.cost += 6 * unreadApprovals.length
      await this.bell.op({ op: 'readAll' })
    } else if (a === 7) {
      this.cost +=
        15 * unreadApprovals.length +
        1.5 * this.items.filter((n) => !n.read && (n.kind === 'finished' || n.kind === 'problem')).length
      await this.bell.op({ op: 'clear' })
    }
    this.dirty = true
  }

  async apply(a) {
    this.c[`act${a}`] = (this.c[`act${a}`] || 0) + 1
    const before = this.cost
    if (a !== 0) this.cost += 0.1 // acting is never free, even when there is nothing to act on
    if (a === 1) await this.send('a')
    else if (a === 2) await this.send('b')
    else if (a === 3) this.drop('a')
    else if (a === 4) this.drop('b')
    else if (a >= 5 && a <= 7) await this.bellOp(a)
    else if (a === 8) this.stop('a')
    else if (a === 9) this.stop('b')
    else if (a === 10 || a === 11) {
      const was = this.notify
      this.notify = a === 11
      if (was !== this.notify) this.c[a === 10 ? 'mutes' : 'unmutes']++
    }
    this.k.acts += this.cost - before
  }

  accrue() {
    let delay = 0
    for (const chat of CHATS) for (const m of queueOf(this.q, chat)) delay += 0.3 * (m.urgent ? 3 : 1)
    const stale = this.items.filter((n) => (this.at(this.t) - n.at) / TICK_MS > 30).length
    const clutter = 0.1 * Math.max(0, this.items.length - 8) + 0.05 * stale // read or unread: a long bell is a long bell
    let hung = 0
    for (const chat of CHATS) if (this.run[chat]?.stuck) hung += 1
    let stall = 0
    for (const p of this.approvals) if (this.t - p.since > 12) stall += 2
    this.cost += delay + clutter + hung + stall
    this.k.delay += delay
    this.k.clutter += clutter
    this.k.hung += hung
    this.k.stall += stall
    if (this.mode === 'active') {
      this.c.activeTicks++
      if (!this.notify) this.c.mutedActive++
    } else {
      this.c.awayTicks++
      if (!this.notify) this.c.mutedAway++
    }
  }

  async step(t, decide) {
    this.t = t
    const clean = this.sess[t % this.sess.length].clean
    this.mode = clean.mode
    await this.arrivals()
    await this.runs()
    await this.world()
    await this.refresh()
    await this.apply(decide(this.features()))
    await this.refresh()
    this.accrue()
  }

  result() {
    const left = CHATS.reduce((s, c) => s + queueOf(this.q, c).length, 0)
    const sound =
      this.c.arrived === this.c.direct + this.c.queued && this.c.queued === this.c.shifted + this.c.dropped + left
    this.c.approvalsMissed = this.approvals.length
    return {
      score: -this.cost,
      cost: this.cost,
      ...this.c,
      k_delay: this.k.delay,
      k_clutter: this.k.clutter,
      k_hung: this.k.hung,
      k_stall: this.k.stall,
      k_interrupt: this.k.interrupt,
      k_actions: this.k.acts,
      left,
      mechanismIntact: sound ? 1 : 0,
    }
  }
}

/**
 * One simulated 40 minutes of Zod's mechanism, operated by `decide(features) -> action index`.
 * @param {number} seed
 * @param {(f: number[]) => number} decide
 */
export async function runMechanism(seed, decide, over = {}) {
  const sim = new Sim(seed, over)
  for (let t = 0; t < TICKS; t++) await sim.step(t, decide)
  return sim.result()
}

// ---- policies ----------------------------------------------------------------------------------------------------------------------------------------

/** What Zod does today as far as these operations go: a waiting message is sent when its chat is free; nothing else is done for the person. */
export const todayPolicy = (f) => (f[2] === 0 && f[0] > 0 ? 1 : f[3] === 0 && f[1] > 0 ? 2 : 0)

/** Today plus a few sensible hand-written rules: stop a run that shows no progress, dismiss old notes that are not approvals. */
export function rulePolicy(f) {
  const drain = todayPolicy(f)
  if (drain) return drain
  if (f[2] && f[12] > 0.7 && f[14] < 0.25) return 8
  if (f[3] && f[13] > 0.7 && f[15] < 0.25) return 9
  if (f[8] > 0.5 && !f[9]) return 5
  return 0
}

/** The one network as a policy; actions in `ban` are never chosen (the next best is), which is how a behaviour is switched off to see what it was worth. */
export function mechanismPolicy(shape, w, ban = []) {
  const out = new Float64Array(shape.outputs)
  return (f) => {
    forward(shape, w, f, out)
    let best = -1
    for (let i = 0; i < out.length; i++) if (!ban.includes(i) && (best < 0 || out[i] > out[best])) best = i
    return best
  }
}

export const mechanismWorld = {
  shape: { inputs: MECH_FEATURES.length, hidden: 12, outputs: MECH_ACTIONS.length },
  features: MECH_FEATURES,
  actions: MECH_ACTIONS,
  safe: 0,
  kind: 'mechanism',
  run: runMechanism,
  policy: (w) => mechanismPolicy(mechanismWorld.shape, w),
}
