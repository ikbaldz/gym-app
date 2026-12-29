// Dev only (`npm run mock`): the contract of the SQLite repository without a database. A reload starts it again.
import { SESSIONS } from '../domain/ledger'
import { tidyName, type Member } from '../domain/roster'
import type { GymData, Repository } from './repository'

export function memoryRepository(data: GymData): Repository {
  let { sessionPrice, packPrices, members } = data
  let lastBackup: number | null = null
  let licence: { code: string; key: string | null } | undefined
  let pin: Awaited<ReturnType<Repository['getPin']>> = null
  const update = (id: string, change: (member: Member) => Member) => {
    members = members.map((m) => (m.id === id ? change(m) : m))
  }
  return {
    listMembers: async () => members,
    getMember: async (id) => members.find((m) => m.id === id),
    getFirstPaymentDay: async () => {
      const days = members.flatMap((m) => m.ledger.payments.filter((p) => p.deletedAt === null).map((p) => p.day))
      return days.length ? Math.min(...days) : null
    },
    getPrices: async () => ({ session: sessionPrice, pack12: SESSIONS.pack12 * sessionPrice, pack16: SESSIONS.pack16 * sessionPrice, ...packPrices }),
    setPrices: async ({ session, ...packs }) => {
      sessionPrice = session
      packPrices = packs
    },
    getLastBackup: async () => lastBackup,
    setLastBackup: async (day) => {
      lastBackup = day
    },
    updateDetails: async (id, name, phone) => update(id, (m) => ({ ...m, name: tidyName(name), phone: phone.trim() })),
    changeLedger: async (id, change) => {
      const old = members.find((m) => m.id === id)
      if (!old) throw new Error(`No member: ${id}`)
      const ledger = change(old.ledger)
      update(id, (m) => ({ ...m, ledger }))
      return ledger
    },
    addMember: async (member) => {
      members = [...members.filter((m) => m.id !== member.id), member]
    },
    deleteMember: async (id) => {
      members = members.filter((m) => m.id !== id)
    },
    readAll: async () => ({ sessionPrice, ...(packPrices && { packPrices }), members }),
    replaceAll: async (next) => {
      ;({ sessionPrice, packPrices, members } = next)
    },
    getLicence: async (makeCode) => (licence ??= { code: makeCode(), key: null }),
    setLicenceKey: async (key) => {
      if (licence) licence = { ...licence, key }
    },
    getPin: async () => pin,
    setPin: async (next) => {
      pin = next
    },
    clearPin: async () => {
      pin = null
    },
  }
}
