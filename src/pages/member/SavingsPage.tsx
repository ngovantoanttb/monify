import React from 'react'
import { ChevronDown, Loader2, PiggyBank, Settings2, Trash2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { addMonthsToDate, formatCurrency, calculateSavingsFutureValue, calculateSavingsSchedule, toVnDate } from '@/lib/finance'
import { savingsService } from '@/features/savings/services/savings'
import { useAuthStore } from '@/stores/auth'
import { toast } from 'sonner'
import type { SavingsPlan } from '@shared/types'
import { Pagination } from '@/components/shared/Pagination'

function parseMoney(value: string): number {
  const normalized = value.replace(/\D/g, '')
  return normalized ? Number(normalized) : 0
}

function formatMoneyInput(value: string): string {
  const amount = parseMoney(value)
  return amount > 0 ? new Intl.NumberFormat('vi-VN').format(amount) : ''
}

function formatDate(value: string): string {
  return value ? value.split('-').reverse().join('/') : '—'
}

function payoutLabel(value: SavingsPlan['interestPayout']): string {
  if (value === 'monthly_cash') return 'Nhận lãi hàng tháng'
  if (value === 'maturity_cash') return 'Nhận lãi cuối kỳ'
  return 'Tái tục vào gốc'
}

export function SavingsPage() {
  const { user } = useAuthStore()
  const [plans, setPlans] = React.useState<SavingsPlan[]>([])
  const [planName, setPlanName] = React.useState('Kế hoạch tiết kiệm')
  const [isSaving, setIsSaving] = React.useState(false)
  const [initialDeposit, setInitialDeposit] = React.useState('')
  const [monthlyDeposit, setMonthlyDeposit] = React.useState('')
  const [annualRate, setAnnualRate] = React.useState('6')
  const [termMonths, setTermMonths] = React.useState('12')
  const [depositTiming, setDepositTiming] = React.useState<'beginning' | 'end'>('end')
  const [startDate, setStartDate] = React.useState(() => toVnDate(Date.now()))
  const [dayCountBasis, setDayCountBasis] = React.useState<360 | 365>(365)
  const [interestPayout, setInterestPayout] = React.useState<'reinvest' | 'monthly_cash' | 'maturity_cash'>('reinvest')
  const [taxPercent, setTaxPercent] = React.useState('0')
  const [feeAmount, setFeeAmount] = React.useState('')
  const [plansPage, setPlansPage] = React.useState(1)
  const [schedulePages, setSchedulePages] = React.useState<Record<string, number>>({})
  const plansPerPage = 5
  const scheduleRowsPerPage = 6
  const totalPlansPages = Math.max(1, Math.ceil(plans.length / plansPerPage))
  const visiblePlans = plans.slice((plansPage - 1) * plansPerPage, plansPage * plansPerPage)

  React.useEffect(() => {
    if (!user?.uid) return
    savingsService.getPlans(user.uid).then(setPlans).catch(() => toast.error('Không thể tải kế hoạch tiết kiệm'))
  }, [user?.uid])

  const result = calculateSavingsFutureValue({
    initialDeposit: parseMoney(initialDeposit),
    monthlyDeposit: parseMoney(monthlyDeposit),
    annualRatePercent: Number(annualRate.replace(',', '.')) || 0,
    termMonths: Number(termMonths) || 0,
    depositAtBeginningOfMonth: depositTiming === 'beginning',
    startDate,
    dayCountBasis,
    interestPayout,
    taxPercent: Number(taxPercent.replace(',', '.')) || 0,
    feeAmount: parseMoney(feeAmount),
  })
  const firstDepositDate = startDate
    ? depositTiming === 'beginning'
      ? startDate
      : addMonthsToDate(startDate, 1)
    : ''

  const savePlan = async () => {
    if (!user?.uid || !planName.trim()) return
    setIsSaving(true)
    try {
      const plan = await savingsService.createPlan(user.uid, {
        name: planName,
        initialDeposit: parseMoney(initialDeposit),
        monthlyDeposit: parseMoney(monthlyDeposit),
        annualRatePercent: Number(annualRate.replace(',', '.')) || 0,
        termMonths: Number(termMonths) || 0,
        depositTiming,
        startDate,
        dayCountBasis,
        interestPayout,
        taxPercent: Number(taxPercent.replace(',', '.')) || 0,
        feeAmount: parseMoney(feeAmount),
      })
      setPlans((current) => [plan, ...current])
      toast.success('Đã lưu kế hoạch tiết kiệm')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể lưu kế hoạch')
    } finally {
      setIsSaving(false)
    }
  }

  const deletePlan = async (planId: string) => {
    if (!user?.uid) return
    try {
      await savingsService.deletePlan(user.uid, planId)
      setPlans((current) => current.filter((plan) => plan.id !== planId))
      toast.success('Đã xóa kế hoạch')
    } catch {
      toast.error('Không thể xóa kế hoạch')
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-16 md:pb-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">Gửi tiết kiệm</h2>
        <p className="text-xs text-muted-foreground sm:text-sm">
          Tính số tiền nhận được khi gửi ban đầu và nộp thêm đều mỗi tháng.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <PiggyBank className="h-5 w-5 text-primary" />
            Thông tin khoản gửi
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="savings-initial">Số tiền gửi ban đầu (đ)</Label>
            <Input id="savings-initial" inputMode="numeric" value={initialDeposit} onChange={(e) => setInitialDeposit(formatMoneyInput(e.target.value))} placeholder="30.000.000" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="savings-monthly">Số tiền gửi mỗi tháng (đ)</Label>
            <Input id="savings-monthly" inputMode="numeric" value={monthlyDeposit} onChange={(e) => setMonthlyDeposit(formatMoneyInput(e.target.value))} placeholder="5.000.000" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="savings-rate">Lãi suất (%/năm)</Label>
            <Input id="savings-rate" inputMode="decimal" value={annualRate} onChange={(e) => setAnnualRate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="savings-term">Thời gian gửi (tháng)</Label>
            <Input id="savings-term" type="number" min={1} value={termMonths} onChange={(e) => setTermMonths(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="savings-name">Tên kế hoạch</Label>
            <Input id="savings-name" value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="Ví dụ: Quỹ mua xe" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="savings-start-date">Ngày bắt đầu gửi *</Label>
            <Input id="savings-start-date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <details className="group sm:col-span-2">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl border border-border/60 px-3 py-2.5 text-sm font-semibold text-foreground hover:bg-muted/40">
              <Settings2 className="h-4 w-4 text-primary" />
              Cấu hình nâng cao
              <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-3 grid gap-4 rounded-xl border border-border/50 bg-muted/20 p-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="savings-day-count">Cơ sở tính lãi</Label>
                <select id="savings-day-count" value={dayCountBasis} onChange={(e) => setDayCountBasis(Number(e.target.value) as 360 | 365)} className="h-11 w-full rounded-xl border border-input bg-background px-3">
                  <option value={365}>365 ngày thực tế</option>
                  <option value={360}>360 ngày quy ước</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="savings-payout">Cách nhận lãi</Label>
                <select id="savings-payout" value={interestPayout} onChange={(e) => setInterestPayout(e.target.value as typeof interestPayout)} className="h-11 w-full rounded-xl border border-input bg-background px-3">
                  <option value="reinvest">Tái tục vào gốc</option>
                  <option value="monthly_cash">Nhận tiền lãi hàng tháng</option>
                  <option value="maturity_cash">Nhận lãi cuối kỳ</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="savings-tax">Thuế trên tiền lãi (%)</Label>
                <Input id="savings-tax" inputMode="decimal" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="savings-fee">Phí mở/tất toán (đ)</Label>
                <Input id="savings-fee" inputMode="numeric" value={feeAmount} onChange={(e) => setFeeAmount(formatMoneyInput(e.target.value))} placeholder="0" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="savings-timing">Thời điểm nộp tiền mỗi kỳ</Label>
                <select id="savings-timing" value={depositTiming} onChange={(e) => setDepositTiming(e.target.value as 'beginning' | 'end')} className="h-11 w-full rounded-xl border border-input bg-background px-3">
                  <option value="end">Cuối mỗi kỳ (ngày tương ứng)</option>
                  <option value="beginning">Đầu mỗi kỳ (ngày bắt đầu)</option>
                </select>
                <p className="text-xs text-muted-foreground">Lãi bắt đầu từ ngày gửi; kỳ gửi đếm theo ngày tương ứng. Kỳ nộp đầu tiên: {firstDepositDate ? firstDepositDate.split('-').reverse().join('/') : '—'}</p>
              </div>
            </div>
          </details>
          <button
            type="button"
            onClick={savePlan}
            disabled={isSaving || !user?.uid}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground sm:col-span-2"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            Lưu kế hoạch
          </button>
        </CardContent>
      </Card>

      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="grid gap-3 p-4 sm:grid-cols-5">
          <div>
            <div className="text-xs text-muted-foreground">Tổng tiền đã gửi</div>
            <div className="mt-1 font-bold">{formatCurrency(result.contributedAmount)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Tiền lãi dự kiến</div>
            <div className="mt-1 font-bold text-amber-600">{formatCurrency(result.interestAmount)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Thuế / phí</div>
            <div className="mt-1 font-bold text-destructive">{formatCurrency(result.taxAmount + result.feeAmount)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Tổng nhận cuối kỳ</div>
            <div className="mt-1 text-lg font-bold text-primary">{formatCurrency(result.finalAmount)}</div>
          </div>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Mô phỏng theo ngày thực tế của từng kỳ, cơ sở {dayCountBasis} ngày, cách nhận lãi đã chọn và các khoản thuế/phí. Số thực tế của ngân hàng có thể khác nếu sản phẩm có lãi suất bậc thang, ngày nghỉ hoặc điều kiện riêng.
      </p>

      {plans.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Kế hoạch đã lưu</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {visiblePlans.map((plan) => {
              const planInput = {
                initialDeposit: plan.initialDeposit,
                monthlyDeposit: plan.monthlyDeposit,
                annualRatePercent: plan.annualRatePercent,
                termMonths: plan.termMonths,
                depositAtBeginningOfMonth: plan.depositTiming === 'beginning',
                startDate: plan.startDate,
                dayCountBasis: plan.dayCountBasis,
                interestPayout: plan.interestPayout,
                taxPercent: plan.taxPercent,
                feeAmount: plan.feeAmount,
              }
              const planResult = calculateSavingsFutureValue(planInput)
              const schedule = calculateSavingsSchedule(planInput)
              const maturityDate = addMonthsToDate(plan.startDate, plan.termMonths)
              const schedulePage = Math.min(schedulePages[plan.id] || 1, Math.max(1, Math.ceil(schedule.length / scheduleRowsPerPage)))
              const visibleSchedule = schedule.slice((schedulePage - 1) * scheduleRowsPerPage, schedulePage * scheduleRowsPerPage)
              return (
                <details key={plan.id} className="rounded-xl border border-border/60 p-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{plan.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {formatDate(plan.startDate)} → {formatDate(maturityDate)} · {plan.termMonths} tháng · {plan.annualRatePercent}%/năm · nhận {formatCurrency(planResult.finalAmount)}
                      </div>
                    </div>
                    <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </summary>
                  <div className="mt-4 space-y-4 border-t border-border/60 pt-4">
                    <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                      <div><div className="text-xs text-muted-foreground">Gửi ban đầu</div><div className="font-semibold">{formatCurrency(plan.initialDeposit)}</div></div>
                      <div><div className="text-xs text-muted-foreground">Nộp mỗi tháng</div><div className="font-semibold">{formatCurrency(plan.monthlyDeposit)}</div></div>
                      <div><div className="text-xs text-muted-foreground">Thời điểm nộp</div><div className="font-semibold">{plan.depositTiming === 'beginning' ? 'Đầu kỳ' : 'Cuối kỳ'}</div></div>
                      <div><div className="text-xs text-muted-foreground">Cơ sở tính lãi</div><div className="font-semibold">{plan.dayCountBasis} ngày</div></div>
                      <div><div className="text-xs text-muted-foreground">Cách nhận lãi</div><div className="font-semibold">{payoutLabel(plan.interestPayout)}</div></div>
                      <div><div className="text-xs text-muted-foreground">Thuế / phí</div><div className="font-semibold">{plan.taxPercent}% · {formatCurrency(plan.feeAmount)}</div></div>
                    </div>
                    <div className="grid gap-2 rounded-lg bg-muted/40 p-3 text-sm sm:grid-cols-3">
                      <div><span className="text-muted-foreground">Tổng đã gửi:</span> <strong>{formatCurrency(planResult.contributedAmount)}</strong></div>
                      <div><span className="text-muted-foreground">Lãi sau thuế/phí:</span> <strong>{formatCurrency(planResult.interestAmount)}</strong></div>
                      <div><span className="text-muted-foreground">Tổng nhận:</span> <strong className="text-primary">{formatCurrency(planResult.finalAmount)}</strong></div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[620px] text-left text-xs">
                        <thead className="border-b border-border/60 text-muted-foreground"><tr><th className="p-2">Kỳ</th><th className="p-2">Khoảng tính lãi</th><th className="p-2 text-right">Nộp thêm</th><th className="p-2 text-right">Lãi kỳ</th><th className="p-2 text-right">Số dư</th></tr></thead>
                        <tbody>{visibleSchedule.map((row) => <tr key={row.period} className="border-b border-border/40 last:border-0"><td className="p-2">{row.period}</td><td className="p-2">{formatDate(row.startDate)}–{formatDate(row.endDate)}</td><td className="p-2 text-right">{formatCurrency(row.depositAmount)}</td><td className="p-2 text-right">{formatCurrency(row.interestAmount)}</td><td className="p-2 text-right font-semibold">{formatCurrency(row.endingBalance)}</td></tr>)}</tbody>
                      </table>
                    </div>
                    <Pagination
                      currentPage={schedulePage}
                      totalPages={Math.ceil(schedule.length / scheduleRowsPerPage)}
                      onPageChange={(page) => setSchedulePages((current) => ({ ...current, [plan.id]: page }))}
                      hideOnSinglePage
                    />
                    <div className="flex justify-end">
                      <button type="button" onClick={() => deletePlan(plan.id)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                        <Trash2 className="h-4 w-4" /> Xóa kế hoạch
                      </button>
                    </div>
                  </div>
                </details>
              )
            })}
            <Pagination
              currentPage={Math.min(plansPage, totalPlansPages)}
              totalPages={totalPlansPages}
              onPageChange={setPlansPage}
              hideOnSinglePage
            />
          </CardContent>
        </Card>
      )}
    </div>
  )
}
