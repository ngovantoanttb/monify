import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { formatCurrency, evaluateBudgetStatus } from '@/lib/finance'
import { Edit2, Plus, AlertCircle, AlertTriangle, CheckCircle2 } from 'lucide-react'
import type { Category, Budget } from '@shared/types'

interface BudgetCardProps {
  category: Category
  budget?: Budget | null
  spent: number
  warningThreshold?: number
  onSetBudget: (category: Category, budget?: Budget | null) => void
}

export function BudgetCard({
  category,
  budget,
  spent,
  warningThreshold = 0.8,
  onSetBudget,
}: BudgetCardProps) {
  const budgetLimit = budget?.amount ?? 0
  const evaluation = evaluateBudgetStatus(budgetLimit, spent, warningThreshold)
  const isBudgeted = budgetLimit > 0

  let statusBadgeVariant: 'default' | 'secondary' | 'destructive' | 'outline' | 'warning' = 'outline'
  let statusBadgeText = 'Chưa đặt ngân sách'
  let progressColor = 'bg-primary'
  let statusIcon = null

  if (isBudgeted) {
    if (evaluation.status === 'exceeded') {
      statusBadgeVariant = 'destructive'
      statusBadgeText = `Vượt ${((evaluation.percentage - 1) * 100).toFixed(0)}%`
      progressColor = 'bg-destructive'
      statusIcon = <AlertCircle className="w-3.5 h-3.5 mr-1" />
    } else if (evaluation.status === 'reached') {
      statusBadgeVariant = 'warning'
      statusBadgeText = 'Đã chạm ngưỡng'
      progressColor = 'bg-amber-500'
      statusIcon = <AlertTriangle className="w-3.5 h-3.5 mr-1" />
    } else if (evaluation.status === 'warning') {
      statusBadgeVariant = 'warning'
      statusBadgeText = `Sắp chạm (${(evaluation.percentage * 100).toFixed(0)}%)`
      progressColor = 'bg-amber-500'
      statusIcon = <AlertTriangle className="w-3.5 h-3.5 mr-1" />
    } else {
      statusBadgeVariant = 'secondary'
      statusBadgeText = 'Trong ngân sách'
      progressColor = 'bg-emerald-600 dark:bg-emerald-500'
      statusIcon = <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
    }
  }

  const progressPercent = isBudgeted
    ? Math.min(100, Math.round(evaluation.percentage * 100))
    : 0

  return (
    <Card className="p-3.5 sm:p-4 space-y-3 hover:shadow-xs transition-shadow border-border/70 overflow-hidden min-w-0">
      <div className="flex items-center justify-between gap-2.5 sm:gap-3 min-w-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-sm shrink-0 shadow-xs"
            style={{ backgroundColor: category.color }}
          >
            {category.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="font-semibold text-sm sm:text-base text-foreground truncate leading-tight" title={category.name}>
              {category.name}
            </h4>
            <p className="text-xs text-muted-foreground mt-1 break-all">
              Đã chi <span className="font-medium text-foreground">{formatCurrency(spent)}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center shrink-0">
          {isBudgeted ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onSetBudget(category, budget)}
              className="h-8 px-2 sm:px-2.5 rounded-lg text-muted-foreground hover:bg-transparent hover:text-foreground touch-target"
              aria-label={`Sửa ngân sách ${category.name}`}
            >
              <Edit2 className="w-3.5 h-3.5 sm:mr-1" />
              <span className="text-xs hidden sm:inline">Sửa</span>
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onSetBudget(category, budget)}
              className="h-8 px-2.5 rounded-lg text-primary border-primary/30 hover:bg-primary/5 hover:text-primary font-medium text-xs touch-target shrink-0"
              aria-label={`Đặt ngân sách ${category.name}`}
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              <span>Đặt hạn mức</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40">
        {isBudgeted ? (
          <div className="w-full space-y-1.5">
            <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                <span className="text-muted-foreground break-all">
                  Hạn mức: <strong>{formatCurrency(budgetLimit)}</strong>
                </span>
                <span
                  className={
                    evaluation.remaining < 0
                      ? 'text-destructive font-semibold break-all'
                      : 'text-foreground break-all'
                  }
                >
                  {evaluation.remaining < 0
                    ? `Vượt ${formatCurrency(Math.abs(evaluation.remaining))}`
                    : `Còn lại: ${formatCurrency(evaluation.remaining)}`}
                </span>
              </div>
              <Badge variant={statusBadgeVariant} className="text-[11px] sm:text-xs px-2 py-0.5 font-medium whitespace-nowrap shrink-0">
                {statusIcon}
                {statusBadgeText}
              </Badge>
            </div>

            <Progress value={progressPercent} indicatorClassName={progressColor} className="h-2" />
          </div>
        ) : (
          <div className="flex items-center justify-between w-full gap-2">
            <span className="text-xs text-muted-foreground">Trạng thái</span>
            <Badge
              variant="outline"
              className="text-xs px-2 py-0.5 font-medium text-muted-foreground shrink-0"
            >
              Chưa đặt ngân sách
            </Badge>
          </div>
        )}
      </div>
    </Card>
  )
}

