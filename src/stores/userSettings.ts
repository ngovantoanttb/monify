import { create } from 'zustand'
import { ref, get, set, remove } from 'firebase/database'
import { database } from '@/lib/firebase/client'
import { withTimeout } from '@/lib/firebase/timeout'
import type { Account } from '@shared/types'

const STORAGE_KEY_PREFIX = 'monify-default-account-'

function getCachedDefaultAccountId(uid: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return localStorage.getItem(`${STORAGE_KEY_PREFIX}${uid}`)
  } catch {
    return null
  }
}

function setCachedDefaultAccountId(uid: string, accountId: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (accountId) {
      localStorage.setItem(`${STORAGE_KEY_PREFIX}${uid}`, accountId)
    } else {
      localStorage.removeItem(`${STORAGE_KEY_PREFIX}${uid}`)
    }
  } catch {
    // Bỏ qua lỗi truy cập localStorage
  }
}

export function resolveDefaultAccountId(accounts: Account[], defaultAccountId?: string | null, allowManagedIds: string[] = []): string {
  const managedIds = new Set(allowManagedIds)
  const selectableAccounts = accounts.filter((account) => !account.managedBy || managedIds.has(account.id))
  if (defaultAccountId && selectableAccounts.some((acc) => acc.id === defaultAccountId)) {
    return defaultAccountId
  }
  return selectableAccounts[0]?.id || ''
}

export function sortAccountsWithDefault(accounts: Account[], defaultAccountId?: string | null, allowManagedIds: string[] = []): Account[] {
  const managedIds = new Set(allowManagedIds)
  const selectableAccounts = accounts.filter((account) => !account.managedBy || managedIds.has(account.id))
  if (!defaultAccountId) return selectableAccounts
  const defaultAcc = selectableAccounts.find((acc) => acc.id === defaultAccountId)
  if (!defaultAcc) return selectableAccounts
  return [defaultAcc, ...selectableAccounts.filter((acc) => acc.id !== defaultAccountId)]
}

interface UserSettingsState {
  defaultAccountId: string | null
  isLoading: boolean
  loadedUid: string | null
  loadSettings: (uid: string) => Promise<void>
  setDefaultAccountId: (uid: string, accountId: string | null) => Promise<void>
  clearSettings: () => void
}

export const useUserSettingsStore = create<UserSettingsState>((setState, getState) => ({
  defaultAccountId: null,
  isLoading: false,
  loadedUid: null,

  loadSettings: async (uid: string) => {
    if (!uid) return
    const cached = getCachedDefaultAccountId(uid)
    if (cached && getState().loadedUid !== uid) {
      setState({ defaultAccountId: cached })
    }

    setState({ isLoading: true })
    try {
      const snap = await withTimeout(
        get(ref(database, `financial/${uid}/settings/defaultAccountId`)),
        null,
        3000
      )
      if (snap) {
        const val = snap.exists() && typeof snap.val() === 'string' ? snap.val() : null
        setCachedDefaultAccountId(uid, val)
        setState({ defaultAccountId: val, loadedUid: uid, isLoading: false })
      } else {
        setState({ loadedUid: uid, isLoading: false })
      }
    } catch {
      setState({ loadedUid: uid, isLoading: false })
    }
  },

  setDefaultAccountId: async (uid: string, accountId: string | null) => {
    if (!uid) return
    const normalized = accountId && accountId.trim() ? accountId.trim() : null
    const settingRef = ref(database, `financial/${uid}/settings/defaultAccountId`)

    if (normalized) {
      await set(settingRef, normalized)
    } else {
      await remove(settingRef)
    }

    setCachedDefaultAccountId(uid, normalized)
    setState({ defaultAccountId: normalized, loadedUid: uid })
  },

  clearSettings: () => {
    setState({ defaultAccountId: null, isLoading: false, loadedUid: null })
  },
}))

