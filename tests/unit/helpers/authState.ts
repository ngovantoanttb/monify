import type { AuthState } from '@/stores/auth'

export function createAuthState(overrides: Partial<AuthState> = {}): AuthState {
  const user = overrides.user ?? null
  return {
    user,
    isAuthenticated: overrides.isAuthenticated ?? Boolean(user),
    isLoading: overrides.isLoading ?? false,
    setUser: overrides.setUser ?? (() => {}),
    setLoading: overrides.setLoading ?? (() => {}),
    hasRole: overrides.hasRole ?? ((role) => user?.role === role),
    clearAuth: overrides.clearAuth ?? (() => {}),
  }
}
