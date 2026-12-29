import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { describe, expect, test } from 'vitest'
import { addPayment, addVisit, deletePayment, EMPTY_LEDGER, payAndCheckIn, undoLastVisit } from '../domain/ledger'
import { newMember, type Member } from '../domain/roster'
import { parseBackup, toBackup } from './backup'
import type { Db } from './db'
import { openRepository } from './repository'

/** The same SQL the app runs, on the SQLite built into Node. */
function nodeDb(raw = new DatabaseSync(':memory:')): Db {
  raw.exec('PRAGMA foreign_keys = ON')
  return {
    query: async <T>(sql: string, values: SQLInputValue[] = []) => raw.prepare(sql).all(...values) as T[],
    batch: async (statements) => {
      raw.exec('BEGIN')
      try {
        for (const s of statements) raw.prepare(s.sql).run(...((s.values ?? []) as SQLInputValue[]))
        raw.exec('COMMIT')
      } catch (error) {
        raw.exec('ROLLBACK')
        throw error
      }
    },
  }
}

const at = new Date(2026, 11, 23, 14, 5)
const member = (id: string, over: Partial<Parameters<typeof newMember>[0]> = {}): Member =>
  newMember({ id, name: `عضو ${id}`, phone: '0555 12 34 56', plan: 'pack12', discount: 0, sessionPrice: 500, at, ...over })

describe('repository', () => {
  test('data written before the 16-session plan is kept, and the new plan can then be saved', async () => {
    const raw = new DatabaseSync(':memory:')
    const old = await openRepository(nodeDb(raw))
    const before = member('a', { plan: 'single' })
    await old.addMember(before)
    // Back to the schema that shipped before: payments refuses anything but pack12 and single.
    const { sql } = raw.prepare("SELECT sql FROM sqlite_schema WHERE name = 'payments'").get() as { sql: string }
    raw.exec(`CREATE TABLE payments_old ${sql.slice(sql.indexOf('(')).replace("'pack16',", '')};
      INSERT INTO payments_old SELECT * FROM payments; DROP TABLE payments; ALTER TABLE payments_old RENAME TO payments;
      CREATE INDEX payments_member ON payments(member_id); PRAGMA user_version = 4`)

    const repo = await openRepository(nodeDb(raw))
    await repo.addMember(member('b', { plan: 'pack16' }))
    expect(await repo.listMembers()).toEqual([before, member('b', { plan: 'pack16' })])
    const all = await repo.readAll()
    expect(parseBackup(toBackup(all, at))).toEqual(all)
  })

  test('the first payment day ignores deleted payments', async () => {
    const repo = await openRepository(nodeDb())
    expect(await repo.getFirstPaymentDay()).toBeNull()
    const old = member('a', { at: new Date(2026, 0, 5) })
    await repo.addMember({ ...old, ledger: deletePayment(old.ledger, 'a', 1) })
    await repo.addMember(member('b'))
    expect(await repo.getFirstPaymentDay()).toBe(member('b').ledger.payments[0]!.day)
  })

  test('one member is read on its own, with only their records', async () => {
    const repo = await openRepository(nodeDb())
    await repo.addMember(member('a'))
    await repo.addMember(member('b'))
    expect(await repo.getMember('b')).toEqual(member('b'))
    expect(await repo.getMember('none')).toBeUndefined()
  })

  test('deleting a member removes their payments and visits and nobody else', async () => {
    const raw = new DatabaseSync(':memory:')
    const repo = await openRepository(nodeDb(raw))
    const gone = member('a')
    const kept = member('b')
    await repo.addMember({ ...gone, ledger: addVisit(gone.ledger, { id: 'v1', at }) })
    await repo.addMember(kept)
    await repo.deleteMember('a')
    expect(await repo.listMembers()).toEqual([kept])
    for (const table of ['payments', 'visits']) expect(raw.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE member_id = 'a'`).get()!.n).toBe(0)
  })

  test('a saved member comes back exactly, in the order added', async () => {
    const repo = await openRepository(nodeDb())
    const first = member('b')
    const second = member('a', { plan: 'single', discount: 50 })
    await repo.addMember(first)
    await repo.addMember(second)
    expect(await repo.listMembers()).toEqual([first, second])
  })

  test('data survives reopening the same database', async () => {
    const raw = new DatabaseSync(':memory:')
    await (await openRepository(nodeDb(raw))).addMember(member('a'))
    expect(await (await openRepository(nodeDb(raw))).listMembers()).toEqual([member('a')])
  })

  test('a retry with the same id replaces the earlier attempt', async () => {
    const repo = await openRepository(nodeDb())
    await repo.addMember(member('a', { plan: 'single' }))
    await repo.addMember(member('a'))
    expect(await repo.listMembers()).toEqual([member('a')])
  })

  test('a write that fails halfway leaves nothing behind', async () => {
    const repo = await openRepository(nodeDb())
    const broken = member('a', { plan: 'single' })
    broken.ledger.visits[0]!.day = 1.5
    await expect(repo.addMember(broken)).rejects.toThrow()
    expect(await repo.listMembers()).toEqual([])
  })

  test('money must be a whole number', async () => {
    const repo = await openRepository(nodeDb())
    const broken = member('a')
    broken.ledger.payments[0]!.amount = 10.5
    await expect(repo.addMember(broken)).rejects.toThrow()
  })

  test('a database from a newer version is refused', async () => {
    const raw = new DatabaseSync(':memory:')
    raw.exec('PRAGMA user_version = 99')
    await expect(openRepository(nodeDb(raw))).rejects.toThrow()
  })

  test('the session price is 200 until one is stored', async () => {
    expect(await (await openRepository(nodeDb())).getPrices()).toEqual({ session: 200, pack12: 2400, pack16: 3200 })
  })
})

describe('backup', () => {
  const deleted = () => {
    const m = member('a', { plan: 'single' })
    return { ...m, ledger: deletePayment(m.ledger, 'a', at.getTime() + 1) }
  }

  test('export, wipe, import gives the same data, deleted records included', async () => {
    const source = await openRepository(nodeDb())
    await source.addMember(deleted())
    await source.addMember(member('b', { discount: 100 }))
    const file = toBackup(await source.readAll(), at)
    const target = await openRepository(nodeDb())
    await target.addMember(member('old'))
    await target.replaceAll(parseBackup(file))
    expect(await target.readAll()).toEqual(await source.readAll())
  })

  const good = () => JSON.parse(toBackup({ sessionPrice: 500, members: [member('a', { plan: 'single' })] }, at))
  const broken: [string, (file: ReturnType<typeof good>) => void][] = [
    ['another app', (f) => (f.app = 'other')],
    ['a newer format', (f) => (f.version = 2)],
    ['a bad price', (f) => (f.sessionPrice = 0)],
    ['a session price over the limit', (f) => (f.sessionPrice = 10_000_000)],
    ['a payment price over the limit', (f) => Object.assign(f.members[0].ledger.payments[0], { price: 10_000_000, amount: 10_000_000 })],
    ['a missing pack price', (f) => Object.assign(f, { packPrices: { pack12: 2000 } })],
    ['a zero pack price', (f) => Object.assign(f, { packPrices: { pack12: 2000, pack16: 0 } })],
    ['a zero paid pack price', (f) => Object.assign(f.members[0].ledger.payments[0], { packPrice: 0, amount: 0 })],
    ['a paid pack price over the limit', (f) => Object.assign(f.members[0].ledger.payments[0], { packPrice: 160_000_000, amount: 160_000_000 })],
    ['an amount that disagrees with the pack price', (f) => Object.assign(f.members[0].ledger.payments[0], { packPrice: 1 })],
    ['no member list', (f) => delete f.members],
    ['an empty name', (f) => (f.members[0].name = '  ')],
    ['an unknown plan', (f) => (f.members[0].ledger.payments[0].plan = 'monthly')],
    ['an odd discount', (f) => (f.members[0].ledger.payments[0].discount = 25)],
    ['an amount that does not add up', (f) => (f.members[0].ledger.payments[0].amount = 1)],
    ['an order with a gap', (f) => (f.members[0].ledger.payments[0].seq = 100)],
    ['a repeated id', (f) => f.members.push(f.members[0])],
    ['a visit for a missing payment', (f) => (f.members[0].ledger.visits[0].paymentId = 'nope')],
    ['a text date', (f) => (f.members[0].ledger.visits[0].day = '23/12/2026')],
  ]

  test.each(broken)('refuses %s', (_, spoil) => {
    const file = good()
    spoil(file)
    expect(() => parseBackup(JSON.stringify(file))).toThrow()
  })

  test('refuses text that is not JSON', () => {
    expect(() => parseBackup('not a backup')).toThrow()
  })
})

describe('licence', () => {
  test('the install code is made once, and importing a backup keeps the activation', async () => {
    const raw = new DatabaseSync(':memory:')
    const repo = await openRepository(nodeDb(raw))
    expect(await repo.getLicence(() => 'AAAAAAAAAA')).toEqual({ code: 'AAAAAAAAAA', key: null })
    await repo.setLicenceKey('k')
    await repo.replaceAll({ sessionPrice: 300, members: [member('a')] })
    const reopened = await openRepository(nodeDb(raw))
    expect(await reopened.getLicence(() => 'BBBBBBBBBB')).toEqual({ code: 'AAAAAAAAAA', key: 'k' })
    expect(JSON.stringify(await reopened.readAll())).not.toContain('AAAAAAAAAA')
  })

  test('a database from the first version gets the table and keeps its members', async () => {
    const raw = new DatabaseSync(':memory:')
    await (await openRepository(nodeDb(raw))).addMember(member('a'))
    raw.exec('DROP TABLE licence; DROP TABLE pin; PRAGMA user_version = 1')
    const repo = await openRepository(nodeDb(raw))
    expect(await repo.listMembers()).toEqual([member('a')])
    expect((await repo.getLicence(() => 'AAAAAAAAAA')).key).toBeNull()
  })

  test('a backup names the gym and still imports', () => {
    const data = { sessionPrice: 500, members: [member('a')] }
    const file = toBackup(data, at, 'نادي الأبطال')
    expect(JSON.parse(file).gym).toBe('نادي الأبطال')
    expect(parseBackup(file)).toEqual(data)
  })
})

describe('price and details', () => {
  test('a new price is kept and leaves earlier payments alone', async () => {
    const raw = new DatabaseSync(':memory:')
    const repo = await openRepository(nodeDb(raw))
    await repo.addMember(member('a'))
    await repo.setPrices({ session: 350, pack12: 4000, pack16: 5000 })
    const reopened = await openRepository(nodeDb(raw))
    expect(await reopened.getPrices()).toEqual({ session: 350, pack12: 4000, pack16: 5000 })
    expect((await reopened.listMembers())[0]!.ledger.payments).toEqual(member('a').ledger.payments)
  })

  test.each([0, -1, 10.5, 10_000_000, Number.NaN])('a price of %s is refused', async (price) => {
    const repo = await openRepository(nodeDb())
    await expect(repo.setPrices({ session: 200, pack12: price, pack16: 3200 })).rejects.toThrow()
    expect(await repo.getPrices()).toEqual({ session: 200, pack12: 2400, pack16: 3200 })
  })

  test('name and phone change, the records do not', async () => {
    const repo = await openRepository(nodeDb())
    await repo.addMember(member('a'))
    await repo.updateDetails('a', '  اسم   جديد ', ' 0660 ')
    expect(await repo.listMembers()).toEqual([{ ...member('a'), name: 'اسم جديد', phone: '0660' }])
  })

  test('a name cannot be emptied', async () => {
    const repo = await openRepository(nodeDb())
    await repo.addMember(member('a'))
    await expect(repo.updateDetails('a', '  ', '')).rejects.toThrow()
    expect((await repo.listMembers())[0]!.name).toBe('عضو a')
  })
})

describe('check in', () => {
  const visit = (id: string) => (l: Member['ledger']) => addVisit(l, { id, at })

  test('a visit and its undo are kept, and the payment is untouched', async () => {
    const raw = new DatabaseSync(':memory:')
    const repo = await openRepository(nodeDb(raw))
    await repo.addMember(member('a'))
    await repo.addMember(member('b'))
    await repo.changeLedger('a', visit('v1'))
    await repo.changeLedger('a', visit('v2'))
    const after = await repo.changeLedger('a', (l) => undoLastVisit(l, 7))
    expect(after.visits.map((v) => [v.id, v.deletedAt])).toEqual([['v1', null], ['v2', 7]])
    // A reopened database holds exactly what was returned, and nobody else changed.
    const [a, b] = await (await openRepository(nodeDb(raw))).listMembers()
    expect(a!.ledger).toEqual(after)
    expect(a!.ledger.payments).toEqual(member('a').ledger.payments)
    expect(b).toEqual(member('b'))
  })

  test('is refused without a session, and nothing is written', async () => {
    const repo = await openRepository(nodeDb())
    await repo.addMember(member('a', { plan: 'single' }))
    await expect(repo.changeLedger('a', visit('v'))).rejects.toThrow()
    await expect(repo.changeLedger('nobody', visit('v'))).rejects.toThrow()
    expect(await repo.listMembers()).toEqual([member('a', { plan: 'single' })])
  })

  test('paying and checking in are saved together or not at all, and can be backed up', async () => {
    const repo = await openRepository(nodeDb())
    await repo.addMember(member('a', { plan: 'single' }))
    const pay = (visitId: string) => (l: Member['ledger']) => payAndCheckIn(l, { id: 'p2', plan: 'pack12', sessionPrice: 500, discount: 0, at }, visitId)
    // The id of the visit the single session recorded is taken, so the second insert fails.
    await expect(repo.changeLedger('a', pay('a:visit'))).rejects.toThrow()
    expect(await repo.listMembers()).toEqual([member('a', { plan: 'single' })])
    await repo.changeLedger('a', pay('v'))
    await repo.changeLedger('a', (l) => undoLastVisit(l, at.getTime()))
    const all = await repo.readAll()
    expect(parseBackup(toBackup(all, at))).toEqual(all)
  })
})

describe('pack prices', () => {
  test('keeps custom prices and the paid pack price through a backup round trip', () => {
    const ledger = addPayment(EMPTY_LEDGER, { id: 'p1', plan: 'pack16', sessionPrice: 200, packPrice: 3000, discount: 50, at: new Date(2026, 0, 5) })
    expect(ledger.payments[0]).toMatchObject({ price: 200, packPrice: 3000, amount: 1500 })
    const data = { sessionPrice: 200, packPrices: { pack12: 2000, pack16: 3000 }, members: [{ id: 'p1', name: 'أ', phone: '', ledger }] }
    expect(parseBackup(toBackup(data, new Date()))).toEqual(data)
  })
})
