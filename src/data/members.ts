import { isBackupDue } from '../domain/backupDue'
import { addPayment, addVisit, deletePayment as removePayment, payAndCheckIn as payAndVisit, toDayNumber, undoLastVisit, type NewPayment, type Prices } from '../domain/ledger'
import type { Member } from '../domain/roster'
import { newInstallCode, readKey } from '../licence/key'
import { choosePin, tryPin } from '../licence/pin'
import { parseBackup, toBackup } from './backup'
import { openRepository, type GymData, type Repository } from './repository'
import { openSqlite } from './sqlite'

async function open(): Promise<Repository> {
  // `npm run mock` only; every other build drops this branch.
  if (import.meta.env.MODE === 'mock') {
    const [{ memoryRepository }, { seedMembers }] = await Promise.all([import('./memory'), import('./seed')])
    const members = new URLSearchParams(location.search).has('empty') ? [] : seedMembers(new Date())
    return memoryRepository({ sessionPrice: 200, members: members.map((m, i) => ({ ...m, phone: `0550 00 00 0${i + 1}` })) })
  }
  const repository = await openRepository(await openSqlite())
  // Dev only: an empty database starts with the members of the Figma screens.
  if (import.meta.env.DEV && (await repository.listMembers()).length === 0) {
    const { seedMembers } = await import('./seed')
    await repository.replaceAll({ sessionPrice: (await repository.getPrices()).session, members: seedMembers(new Date()) })
  }
  return repository
}

let opened: Promise<Repository> | undefined
// A failed open is not kept, so the next screen tries again.
const repository = () =>
  (opened ??= open().catch((error: unknown) => {
    opened = undefined
    throw error
  }))

export const listMembers = async () => (await repository()).listMembers()
export const getMember = async (id: string) => (await repository()).getMember(id)
export const addMember = async (member: Member) => (await repository()).addMember(member)
export const deleteMember = async (id: string) => (await repository()).deleteMember(id)
export const getPrices = async () => (await repository()).getPrices()
export const setPrices = async (prices: Prices) => (await repository()).setPrices(prices)
export const updateDetails = async (id: string, name: string, phone: string) => (await repository()).updateDetails(id, name, phone)
export const checkIn = async (id: string) =>
  (await repository()).changeLedger(id, (l) => addVisit(l, { id: crypto.randomUUID(), at: new Date() }))
type Paid = Pick<NewPayment, 'plan' | 'discount' | 'sessionPrice' | 'packPrice'>
export const pay = async (id: string, payment: Paid) =>
  (await repository()).changeLedger(id, (l) => addPayment(l, { ...payment, id: crypto.randomUUID(), at: new Date() }))
export const deletePayment = async (id: string, paymentId: string) =>
  (await repository()).changeLedger(id, (l) => removePayment(l, paymentId, Date.now()))
export const payAndCheckIn = async (id: string, payment: Paid) =>
  (await repository()).changeLedger(id, (l) => payAndVisit(l, { ...payment, id: crypto.randomUUID(), at: new Date() }, crypto.randomUUID()))
/** Takes back what one tap saved, a payment and its visit together. */
export const undoRecorded = async (id: string, { paymentId, visited }: { paymentId: string | undefined; visited: boolean }) =>
  (await repository()).changeLedger(id, (l) => {
    const now = Date.now()
    const before = visited ? undoLastVisit(l, now) : l
    return paymentId ? removePayment(before, paymentId, now) : before
  })

// The public half of the signing key; the private half is with the owner. The browser tests are built with their own.
const PUBLIC_KEY: string = import.meta.env.VITE_LICENCE_PUBLIC_KEY ?? '6rF9stvfOjbYK7ybzq_hNkguHjRXAdLj7nOMnN4OX1g'

/** `gym` is null until this installation is activated. */
export async function readLicence(): Promise<{ code: string; gym: string | null }> {
  const { code, key } = await (await repository()).getLicence(newInstallCode)
  return { code, gym: key && (await readKey(key, code, PUBLIC_KEY)) }
}

/** False when the key is not for this installation. */
export async function activate(key: string): Promise<boolean> {
  const { code } = await readLicence()
  if (!(await readKey(key, code, PUBLIC_KEY))) return false
  await (await repository()).setLicenceKey(key)
  return true
}

export const hasPin = async () => (await (await repository()).getPin()) !== null
export const setPin = async (pin: string) => choosePin(await repository(), pin)
export const unlock = async (pin: string) => tryPin(await repository(), pin, Date.now())
/** For a forgotten PIN: the activation key of this installation removes it. False for any other key. */
export async function forgetPin(key: string): Promise<boolean> {
  const { code } = await readLicence()
  if (!(await readKey(key, code, PUBLIC_KEY))) return false
  await (await repository()).clearPin()
  return true
}

export const exportBackup =async (now: Date) => toBackup(await (await repository()).readAll(), now, (await readLicence()).gym)
export const getLastBackup = async () => (await repository()).getLastBackup()
export const markBackedUp = async (now: Date) => (await repository()).setLastBackup(toDayNumber(now))
export async function backupDue(today: number): Promise<boolean> {
  return isBackupDue(await getLastBackup(), await (await repository()).getFirstPaymentDay(), today)
}
export const readBackup = (text: string): GymData => parseBackup(text)
export const restoreBackup = async (data: GymData) => (await repository()).replaceAll(data)
