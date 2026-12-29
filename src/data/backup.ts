// The backup file. Anything read from it is untrusted: every field is checked before it replaces real data.
import { amountFor, normalizeName, type Discount, type Payment, type Plan, type Visit } from '../domain/ledger'
import type { Member } from '../domain/roster'
import { MAX_PRICE, type GymData } from './repository'

/** `gym` is there for whoever opens the file; importing ignores it. */
export function toBackup(data: GymData, now: Date, gym?: string | null): string {
  return JSON.stringify({ app: 'gym-app', version: 1, exportedAt: now.toISOString(), ...(gym && { gym }), ...data })
}

export function parseBackup(text: string): GymData {
  const file = object(JSON.parse(text))
  if (file.app !== 'gym-app' || file.version !== 1) throw new Error('Not a backup this app can read')

  // Ids are unique per kind, as in the database: a member's first payment carries the member's id.
  const seen = { member: new Set<string>(), payment: new Set<string>(), visit: new Set<string>() }
  const unique = (kind: keyof typeof seen, value: unknown) => {
    const id = string(value)
    if (!id || seen[kind].has(id)) throw new Error(`Missing or repeated ${kind} id`)
    seen[kind].add(id)
    return id
  }

  const sessionPrice = amountInRange(file.sessionPrice)
  const packs = file.packPrices === undefined ? undefined : object(file.packPrices)
  const packPrices = packs && { pack12: amountInRange(packs.pack12), pack16: amountInRange(packs.pack16) }
  const members = list(file.members).map((raw): Member => {
    const m = object(raw)
    const name = string(m.name)
    if (!normalizeName(name)) throw new Error('A member needs a name')
    const id = unique('member', m.id)
    const ledger = object(m.ledger)
    const payments = list(ledger.payments).map((value): Payment => {
      const p = object(value)
      const plan = oneOf<Plan>(p.plan, ['pack12', 'pack16', 'single'])
      const discount = oneOf<Discount>(p.discount, [0, 50, 100])
      const price = amountInRange(p.price)
      // A pack left at its default price is 16 sessions at most, so it can pass the typing limit.
      const packPrice = p.packPrice === undefined ? undefined : positive(p.packPrice)
      if (packPrice !== undefined && packPrice > 16 * MAX_PRICE) throw new Error('A price is over the limit')
      if (p.amount !== amountFor(plan, price, discount, packPrice)) throw new Error('A payment amount does not match its price')
      return { id: unique('payment', p.id), seq: positive(p.seq), plan, price, ...(packPrice !== undefined && { packPrice }), discount, amount: p.amount, day: integer(p.day), at: integer(p.at), deletedAt: optional(p.deletedAt, integer) }
    })
    const visits = list(ledger.visits).map((value): Visit => {
      const v = object(value)
      const paymentId = optional(v.paymentId, string)
      if (paymentId !== null && !payments.some((p) => p.id === paymentId)) throw new Error('A visit points to a missing payment')
      return { id: unique('visit', v.id), seq: positive(v.seq), day: integer(v.day), at: integer(v.at), paymentId, deletedAt: optional(v.deletedAt, integer) }
    })
    // The replay follows seq, and the next record takes the count plus one: anything else gives wrong balances.
    const order = [...payments, ...visits].map((r) => r.seq).sort((a, b) => a - b)
    if (order.some((seq, i) => seq !== i + 1)) throw new Error('The records are out of order')
    return { id, name, phone: string(m.phone), ledger: { payments, visits } }
  })
  return { sessionPrice, ...(packPrices && { packPrices }), members }
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Expected an object')
  return value as Record<string, unknown>
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Expected a list')
  return value
}
function string(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Expected text')
  return value
}
function integer(value: unknown): number {
  if (!Number.isSafeInteger(value)) throw new Error('Expected a whole number')
  return value as number
}
function positive(value: unknown): number {
  if (integer(value) <= 0) throw new Error('Expected a positive number')
  return value as number
}
function amountInRange(value: unknown): number {
  if (positive(value) > MAX_PRICE) throw new Error('A price is over the limit')
  return value as number
}
function oneOf<T>(value: unknown, allowed: T[]): T {
  if (!allowed.includes(value as T)) throw new Error(`Unexpected value: ${String(value)}`)
  return value as T
}
const optional = <T>(value: unknown, read: (v: unknown) => T): T | null => (value === null ? null : read(value))
