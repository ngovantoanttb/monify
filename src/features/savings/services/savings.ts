import { auth, database } from '@/lib/firebase/client'
import { get, push, ref, remove, set, serverTimestamp } from 'firebase/database'
import type { SavingsPlan, SavingsDepositTiming, SavingsDayCountBasis, SavingsInterestPayout } from '@shared/types'

export interface SavingsPlanInput {
  name: string
  initialDeposit: number
  monthlyDeposit: number
  annualRatePercent: number
  termMonths: number
  depositTiming: SavingsDepositTiming
  startDate: string
  dayCountBasis: SavingsDayCountBasis
  interestPayout: SavingsInterestPayout
  taxPercent: number
  feeAmount: number
}

function assertAuthorizedUid(uid: string): void {
  if (!uid) throw new Error('Không xác định được người dùng')
  if (auth.currentUser && auth.currentUser.uid !== uid) {
    throw new Error('Bạn không có quyền thao tác dữ liệu của người dùng khác')
  }
}

function mapPlan(id: string, value: Record<string, unknown>): SavingsPlan {
  return {
    id,
    name: String(value.name || ''),
    initialDeposit: Number(value.initialDeposit || 0),
    monthlyDeposit: Number(value.monthlyDeposit || 0),
    annualRatePercent: Number(value.annualRatePercent || 0),
    termMonths: Number(value.termMonths || 0),
    depositTiming: value.depositTiming === 'beginning' ? 'beginning' : 'end',
    startDate: String(value.startDate || ''),
    dayCountBasis: value.dayCountBasis === 360 ? 360 : 365,
    interestPayout: value.interestPayout === 'monthly_cash' || value.interestPayout === 'maturity_cash' ? value.interestPayout : 'reinvest',
    taxPercent: Number(value.taxPercent || 0),
    feeAmount: Number(value.feeAmount || 0),
    createdAt: Number(value.createdAt || 0),
    updatedAt: Number(value.updatedAt || 0),
  }
}

export const savingsService = {
  async getPlans(uid: string): Promise<SavingsPlan[]> {
    assertAuthorizedUid(uid)
    const snapshot = await get(ref(database, `financial/${uid}/savingsPlans`))
    if (!snapshot.exists()) return []
    const plans: SavingsPlan[] = []
    snapshot.forEach((child) => {
      plans.push(mapPlan(child.key!, child.val()))
    })
    return plans.sort((a, b) => b.updatedAt - a.updatedAt)
  },

  async createPlan(uid: string, input: SavingsPlanInput): Promise<SavingsPlan> {
    assertAuthorizedUid(uid)
    const planRef = push(ref(database, `financial/${uid}/savingsPlans`))
    const now = Date.now()
    const data = {
      name: input.name.trim(),
      initialDeposit: Math.round(input.initialDeposit),
      monthlyDeposit: Math.round(input.monthlyDeposit),
      annualRatePercent: input.annualRatePercent,
      termMonths: Math.floor(input.termMonths),
      depositTiming: input.depositTiming,
      startDate: input.startDate,
      dayCountBasis: input.dayCountBasis,
      interestPayout: input.interestPayout,
      taxPercent: input.taxPercent,
      feeAmount: Math.round(input.feeAmount),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }
    await set(planRef, data)
    return { id: planRef.key!, ...data, createdAt: now, updatedAt: now }
  },

  async deletePlan(uid: string, planId: string): Promise<void> {
    assertAuthorizedUid(uid)
    await remove(ref(database, `financial/${uid}/savingsPlans/${planId}`))
  },
}
