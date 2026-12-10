import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  useUserSettingsStore,
  resolveDefaultAccountId,
  sortAccountsWithDefault,
} from '@/stores/userSettings'
import * as firebaseDatabase from 'firebase/database'
import type { Account } from '@shared/types'

vi.mock('@/lib/firebase/client', () => ({
  database: {},
}))

vi.mock('firebase/database', () => ({
  ref: vi.fn((_db, path) => ({ path })),
  get: vi.fn(),
  set: vi.fn().mockResolvedValue(undefined),
  remove: vi.fn().mockResolvedValue(undefined),
}))

const mockAccounts: Account[] = [
  { id: 'acc_1', name: 'Tiền mặt', type: 'cash', openingBalance: 100000, createdAt: 1, updatedAt: 1 },
  { id: 'acc_2', name: 'Techcombank', type: 'bank', openingBalance: 500000, createdAt: 1, updatedAt: 1 },
  { id: 'acc_3', name: 'MoMo', type: 'ewallet', openingBalance: 200000, createdAt: 1, updatedAt: 1 },
]

describe('userSettings store & helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    useUserSettingsStore.getState().clearSettings()
  })

  it('resolveDefaultAccountId trả về defaultAccountId nếu tồn tại trong danh sách ví', () => {
    expect(resolveDefaultAccountId(mockAccounts, 'acc_3')).toBe('acc_3')
  })

  it('resolveDefaultAccountId fallback về ví đầu tiên nếu defaultAccountId không tồn tại hoặc null', () => {
    expect(resolveDefaultAccountId(mockAccounts, 'acc_deleted')).toBe('acc_1')
    expect(resolveDefaultAccountId(mockAccounts, null)).toBe('acc_1')
    expect(resolveDefaultAccountId([], 'acc_1')).toBe('')
  })

  it('sortAccountsWithDefault đưa ví mặc định lên đầu danh sách và giữ nguyên thứ tự các ví còn lại', () => {
    const sorted = sortAccountsWithDefault(mockAccounts, 'acc_3')
    expect(sorted.map((a) => a.id)).toEqual(['acc_3', 'acc_1', 'acc_2'])
  })

  it('setDefaultAccountId lưu vào Firebase, cập nhật store và localStorage', async () => {
    await useUserSettingsStore.getState().setDefaultAccountId('user_1', 'acc_2')

    expect(firebaseDatabase.set).toHaveBeenCalledWith(
      { path: 'financial/user_1/settings/defaultAccountId' },
      'acc_2'
    )
    expect(useUserSettingsStore.getState().defaultAccountId).toBe('acc_2')
    expect(localStorage.getItem('monify-default-account-user_1')).toBe('acc_2')
  })

  it('setDefaultAccountId với null sẽ xóa setting khỏi Firebase và localStorage', async () => {
    localStorage.setItem('monify-default-account-user_1', 'acc_2')
    await useUserSettingsStore.getState().setDefaultAccountId('user_1', null)

    expect(firebaseDatabase.remove).toHaveBeenCalledWith({
      path: 'financial/user_1/settings/defaultAccountId',
    })
    expect(useUserSettingsStore.getState().defaultAccountId).toBeNull()
    expect(localStorage.getItem('monify-default-account-user_1')).toBeNull()
  })

  it('loadSettings đọc giá trị từ Firebase và đồng bộ vào store', async () => {
    vi.mocked(firebaseDatabase.get).mockResolvedValueOnce({
      exists: () => true,
      val: () => 'acc_3',
    } as unknown as Awaited<ReturnType<typeof firebaseDatabase.get>>)

    await useUserSettingsStore.getState().loadSettings('user_1')

    expect(useUserSettingsStore.getState().defaultAccountId).toBe('acc_3')
    expect(useUserSettingsStore.getState().loadedUid).toBe('user_1')
    expect(localStorage.getItem('monify-default-account-user_1')).toBe('acc_3')
  })
})

