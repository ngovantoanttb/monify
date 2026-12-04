import React from 'react'
import { PiggyBank } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatCurrency, calculateSavingsFutureValue } from '@/lib/finance'

function parseMoney(value: string): number {
  const normalized = value.replace(/\D/g, '')
  return normalized ? Number(normalized) : 0
}

export function SavingsPage() {
  const [initialDeposit, setInitialDeposit] = React.useState('')
  const [monthlyDeposit, setMonthlyDeposit] = React.useState('')
  const [annualRate, setAnnualRate] = React.useState('6')
  const [termMonths, setTermMonths] = React.useState('12')
  const [depositTiming, setDepositTiming] = React.useState<'beginning' | 'end'>('end')

  const result = calculateSavingsFutureValue({
    initialDeposit: parseMoney(initialDeposit),
    monthlyDeposit: parseMoney(monthlyDeposit),
    annualRatePercent: Number(annualRate.replace(',', '.')) || 0,
    termMonths: Number(termMonths) || 0,
    depositAtBeginningOfMonth: depositTiming === 'beginning',
  })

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
            <Input id="savings-initial" inputMode="numeric" value={initialDeposit} onChange={(e) => setInitialDeposit(e.target.value)} placeholder="30.000.000" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="savings-monthly">Số tiền gửi mỗi tháng (đ)</Label>
            <Input id="savings-monthly" inputMode="numeric" value={monthlyDeposit} onChange={(e) => setMonthlyDeposit(e.target.value)} placeholder="5.000.000" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="savings-rate">Lãi suất (%/năm)</Label>
            <Input id="savings-rate" inputMode="decimal" value={annualRate} onChange={(e) => setAnnualRate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="savings-term">Thời gian gửi (tháng)</Label>
            <Input id="savings-term" type="number" min={1} value={termMonths} onChange={(e) => setTermMonths(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="savings-timing">Thời điểm nộp tiền hàng tháng</Label>
            <select
              id="savings-timing"
              value={depositTiming}
              onChange={(e) => setDepositTiming(e.target.value as 'beginning' | 'end')}
              className="h-11 w-full rounded-xl border border-input bg-background px-3"
            >
              <option value="end">Cuối tháng</option>
              <option value="beginning">Đầu tháng</option>
            </select>
          </div>
        </CardContent>
      </Card>

      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="grid gap-3 p-4 sm:grid-cols-3">
          <div>
            <div className="text-xs text-muted-foreground">Tổng tiền đã gửi</div>
            <div className="mt-1 font-bold">{formatCurrency(result.contributedAmount)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Tiền lãi dự kiến</div>
            <div className="mt-1 font-bold text-amber-600">{formatCurrency(result.interestAmount)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Tổng nhận cuối kỳ</div>
            <div className="mt-1 text-lg font-bold text-primary">{formatCurrency(result.finalAmount)}</div>
          </div>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Công thức giả định lãi suất cố định trong kỳ và nhập lãi hàng tháng. Số thực tế của ngân hàng có thể khác nếu có ngày gửi, thuế, phí hoặc lãi suất bậc thang.
      </p>
    </div>
  )
}
