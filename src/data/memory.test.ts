import { expect, test } from 'vitest'
import { addVisit } from '../domain/ledger'
import { memoryRepository } from './memory'
import { seedMembers } from './seed'

const now = new Date(2026, 11, 23, 18, 30)

test('keeps a visit, gives the new ledger back, and leaves the others alone', async () => {
  const repository = memoryRepository({ sessionPrice: 200, members: seedMembers(now) })
  const before = await repository.listMembers()
  const ledger = await repository.changeLedger('dev-seed-1', (l) => addVisit(l, { id: 'v', at: now }))
  expect(ledger.visits).toHaveLength(6)
  expect((await repository.getMember('dev-seed-1'))!.ledger).toEqual(ledger)
  expect((await repository.listMembers()).slice(1)).toEqual(before.slice(1))
  await expect(repository.changeLedger('nobody', (l) => l)).rejects.toThrow('No member')
})

test('adds, edits and deletes a member', async () => {
  const repository = memoryRepository({ sessionPrice: 200, members: [] })
  const [member] = seedMembers(now)
  await repository.addMember(member!)
  await repository.updateDetails(member!.id, '  رشيد   بلقاسم ', ' 0550 ')
  expect(await repository.getMember(member!.id)).toMatchObject({ name: 'رشيد بلقاسم', phone: '0550' })
  await repository.deleteMember(member!.id)
  expect(await repository.listMembers()).toEqual([])
})
