import { SESSIONS, type Ledger, type Pack, type Payment, type Prices, type Visit } from '../domain/ledger'
import { tidyName, type Member } from '../domain/roster'
import type { Db, Statement } from './db'

export interface GymData {
  sessionPrice: number
  /** Absent until the manager saves prices: a pack then costs its sessions at the session price. */
  packPrices?: Record<Pack, number>
  members: Member[]
}

// The placeholder price of the design, until the manager saves theirs.
const DEFAULT_PRICE = 200
// Seven digits, as the price field accepts: 16 x price stays a safe integer.
export const MAX_PRICE = 9_999_999

// Append only: a released step is never edited. PRAGMA user_version records how many ran.
const MIGRATIONS: string[][] = [
  [
    'CREATE TABLE members (id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL) STRICT',
    `CREATE TABLE payments (id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), seq INTEGER NOT NULL,
       plan TEXT NOT NULL CHECK (plan IN ('pack12','single')), price INTEGER NOT NULL CHECK (price > 0),
       discount INTEGER NOT NULL CHECK (discount IN (0,50,100)), amount INTEGER NOT NULL CHECK (amount >= 0),
       day INTEGER NOT NULL, at INTEGER NOT NULL, deleted_at INTEGER) STRICT`,
    `CREATE TABLE visits (id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), seq INTEGER NOT NULL,
       day INTEGER NOT NULL, at INTEGER NOT NULL, payment_id TEXT, deleted_at INTEGER) STRICT`,
    'CREATE TABLE settings (key TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT',
  ],
  ['CREATE TABLE licence (id INTEGER PRIMARY KEY CHECK (id = 1), code TEXT NOT NULL, key TEXT) STRICT'],
  ['CREATE TABLE pin (id INTEGER PRIMARY KEY CHECK (id = 1), salt TEXT NOT NULL, hash TEXT NOT NULL, fails INTEGER NOT NULL, until INTEGER NOT NULL) STRICT'],
  ['CREATE INDEX IF NOT EXISTS payments_member ON payments(member_id)', 'CREATE INDEX IF NOT EXISTS visits_member ON visits(member_id)'],
  // SQLite cannot widen a CHECK, so the table is rebuilt to accept the 16-session plan.
  [
    `CREATE TABLE payments_new (id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), seq INTEGER NOT NULL,
       plan TEXT NOT NULL CHECK (plan IN ('pack12','pack16','single')), price INTEGER NOT NULL CHECK (price > 0),
       discount INTEGER NOT NULL CHECK (discount IN (0,50,100)), amount INTEGER NOT NULL CHECK (amount >= 0),
       day INTEGER NOT NULL, at INTEGER NOT NULL, deleted_at INTEGER) STRICT`,
    'INSERT INTO payments_new SELECT id, member_id, seq, plan, price, discount, amount, day, at, deleted_at FROM payments',
    'DROP TABLE payments',
    'ALTER TABLE payments_new RENAME TO payments',
    'CREATE INDEX payments_member ON payments(member_id)',
  ],
  ['ALTER TABLE payments ADD COLUMN pack_price INTEGER CHECK (pack_price > 0)'],
]

function insertRecords(id: string, { payments, visits }: Ledger): Statement[] {
  return [
    ...payments.map((p) => ({
      sql: 'INSERT INTO payments (id, member_id, seq, plan, price, pack_price, discount, amount, day, at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      values: [p.id, id, p.seq, p.plan, p.price, p.packPrice ?? null, p.discount, p.amount, p.day, p.at, p.deletedAt],
    })),
    ...visits.map((v) => ({
      sql: 'INSERT INTO visits (id, member_id, seq, day, at, payment_id, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      values: [v.id, id, v.seq, v.day, v.at, v.paymentId, v.deletedAt],
    })),
  ]
}

const putSetting = (key: string, value: number): Statement => ({ sql: 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', values: [key, value] })
const priceStatements = (session: number, packs?: Record<Pack, number>): Statement[] => [
  putSetting('sessionPrice', session),
  ...(packs
    ? [putSetting('pack12Price', packs.pack12), putSetting('pack16Price', packs.pack16)]
    : [{ sql: "DELETE FROM settings WHERE key IN ('pack12Price','pack16Price')" }]),
]

const insertMember = ({ id, name, phone, ledger }: Member): Statement[] => [
  { sql: 'INSERT INTO members (id, name, phone) VALUES (?, ?, ?)', values: [id, name, phone] },
  ...insertRecords(id, ledger),
]

/** Everything stored about one member. */
const removeMember = (id: string): Statement[] =>
  ['DELETE FROM visits WHERE member_id = ?', 'DELETE FROM payments WHERE member_id = ?', 'DELETE FROM members WHERE id = ?'].map((sql) => ({ sql, values: [id] }))

export async function openRepository(db: Db) {
  const [row] = await db.query<{ user_version: number }>('PRAGMA user_version')
  const version = row!.user_version
  if (version > MIGRATIONS.length) throw new Error(`The data was written by a newer app (version ${version})`)
  for (let i = version; i < MIGRATIONS.length; i++) {
    await db.batch([...MIGRATIONS[i]!, `PRAGMA user_version = ${i + 1}`].map((sql) => ({ sql })))
  }

  /** Everyone, or only the member named. */
  async function listMembers(only?: string): Promise<Member[]> {
    const where = (column: string) => (only === undefined ? '' : ` WHERE ${column} = ?`)
    const values = only === undefined ? [] : [only]
    const members = await db.query<Omit<Member, 'ledger'>>(`SELECT id, name, phone FROM members${where('id')} ORDER BY rowid`, values)
    // One row per member, not one per record: each row that crosses to the phone's database and back costs time.
    const records = async <T extends { seq: number }>(table: 'payments' | 'visits', fields: string) => {
      const rows = await db.query<{ memberId: string; list: string }>(
        `SELECT member_id AS memberId, json_group_array(json_object(${fields})) AS list FROM ${table}${where('member_id')} GROUP BY member_id`,
        values,
      )
      // The order inside a group is not promised, and the replay follows seq.
      return new Map(rows.map((r) => [r.memberId, (JSON.parse(r.list) as T[]).sort((a, b) => a.seq - b.seq)]))
    }
    const payments = await records<Payment>('payments', "'id', id, 'seq', seq, 'plan', plan, 'price', price, 'packPrice', pack_price, 'discount', discount, 'amount', amount, 'day', day, 'at', at, 'deletedAt', deleted_at")
    const visits = await records<Visit>('visits', "'id', id, 'seq', seq, 'day', day, 'at', at, 'paymentId', payment_id, 'deletedAt', deleted_at")
    for (const p of [...payments.values()].flat()) if (p.packPrice === null) delete p.packPrice
    return members.map((m) => ({ id: m.id, name: m.name, phone: m.phone, ledger: { payments: payments.get(m.id) ?? [], visits: visits.get(m.id) ?? [] } }))
  }

  async function storedPrices() {
    const rows = await db.query<{ key: string; value: number }>("SELECT key, value FROM settings WHERE key IN ('sessionPrice','pack12Price','pack16Price')")
    const stored = new Map(rows.map((r) => [r.key, r.value]))
    const pack12 = stored.get('pack12Price')
    const pack16 = stored.get('pack16Price')
    return { session: stored.get('sessionPrice') ?? DEFAULT_PRICE, packs: pack12 && pack16 ? { pack12, pack16 } : undefined }
  }
  async function getPrices(): Promise<Prices> {
    const { session, packs } = await storedPrices()
    return { session, pack12: SESSIONS.pack12 * session, pack16: SESSIONS.pack16 * session, ...packs }
  }

  const getMember = async (id: string): Promise<Member | undefined> => (await listMembers(id))[0]

  return {
    listMembers: () => listMembers(),
    getMember,
    getFirstPaymentDay: async (): Promise<number | null> => (await db.query<{ day: number | null }>('SELECT MIN(day) AS day FROM payments WHERE deleted_at IS NULL'))[0]!.day,
    getPrices,
    /** The day number of the last exported backup, or null. A fact about this phone, so never part of a backup. */
    getLastBackup: async (): Promise<number | null> => {
      const [stored] = await db.query<{ value: number }>("SELECT value FROM settings WHERE key = 'lastBackup'")
      return stored?.value ?? null
    },
    setLastBackup: (day: number) => db.batch([{ sql: "INSERT OR REPLACE INTO settings (key, value) VALUES ('lastBackup', ?)", values: [day] }]),
    /** Only later payments use it: each payment keeps the price it was made at. */
    setPrices: async ({ session, pack12, pack16 }: Prices) => {
      for (const price of [session, pack12, pack16]) {
        if (!Number.isInteger(price) || price <= 0 || price > MAX_PRICE) throw new Error(`Invalid price: ${price}`)
      }
      await db.batch(priceStatements(session, { pack12, pack16 }))
    },
    updateDetails: async (id: string, name: string, phone: string) =>
      db.batch([{ sql: 'UPDATE members SET name = ?, phone = ? WHERE id = ?', values: [tidyName(name), phone.trim(), id] }]),
    /** The code that names this installation, made once, and the activation key when one was accepted. Never part of a backup. */
    getLicence: async (makeCode: () => string): Promise<{ code: string; key: string | null }> => {
      const read = () => db.query<{ code: string; key: string | null }>('SELECT code, key FROM licence')
      const [stored] = await read()
      if (stored) return stored
      await db.batch([{ sql: 'INSERT OR IGNORE INTO licence (id, code) VALUES (1, ?)', values: [makeCode()] }])
      return (await read())[0]!
    },
    setLicenceKey: (key: string) => db.batch([{ sql: 'UPDATE licence SET key = ?', values: [key] }]),
    /** The lock of this phone. Never part of a backup. */
    getPin: async (): Promise<{ salt: string; hash: string; fails: number; until: number } | null> => {
      const [stored] = await db.query<{ salt: string; hash: string; fails: number; until: number }>('SELECT salt, hash, fails, until FROM pin')
      return stored ?? null
    },
    setPin: ({ salt, hash, fails, until }: { salt: string; hash: string; fails: number; until: number }) =>
      db.batch([{ sql: 'INSERT OR REPLACE INTO pin (id, salt, hash, fails, until) VALUES (1, ?, ?, ?, ?)', values: [salt, hash, fails, until] }]),
    clearPin: () => db.batch([{ sql: 'DELETE FROM pin' }]),
    /** Applies a ledger function to what is stored now, saves what it added or tombstoned, and returns the result. */
    changeLedger: async (id: string, change: (ledger: Ledger) => Ledger): Promise<Ledger> => {
      const old = (await getMember(id))?.ledger
      if (!old) throw new Error(`No member: ${id}`)
      const next = change(old)
      const tombstone = (table: 'payments' | 'visits') =>
        old[table].flatMap((r, i) => {
          const { deletedAt } = next[table][i]!
          return deletedAt === r.deletedAt ? [] : [{ sql: `UPDATE ${table} SET deleted_at = ? WHERE id = ?`, values: [deletedAt, r.id] }]
        })
      const added = { payments: next.payments.slice(old.payments.length), visits: next.visits.slice(old.visits.length) }
      await db.batch([...tombstone('payments'), ...tombstone('visits'), ...insertRecords(id, added)])
      return next
    },
    /** For a new member only: a retry with the same id replaces what the earlier attempt wrote. */
    addMember: (member: Member) => db.batch([...removeMember(member.id), ...insertMember(member)]),
    /** For good: only a backup made earlier still holds them. */
    deleteMember: (id: string) => db.batch(removeMember(id)),
    readAll: async (): Promise<GymData> => {
      const { session, packs } = await storedPrices()
      return { sessionPrice: session, ...(packs && { packPrices: packs }), members: await listMembers() }
    },
    replaceAll: (data: GymData) =>
      db.batch([
        ...['DELETE FROM visits', 'DELETE FROM payments', 'DELETE FROM members'].map((sql) => ({ sql })),
        ...priceStatements(data.sessionPrice, data.packPrices),
        ...data.members.flatMap(insertMember),
      ]),
  }
}

export type Repository = Awaited<ReturnType<typeof openRepository>>
