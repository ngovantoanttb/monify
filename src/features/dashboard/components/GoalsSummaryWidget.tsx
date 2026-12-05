import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { formatCurrency } from '@/lib/finance'
import { Target, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Goal } from '@shared/types'

interface GoalsSummaryWidgetProps {
  goals: Goal[]
}

export function GoalsSummaryWidget({ goals }: GoalsSummaryWidgetProps) {
  if (goals.length === 0) return null

  let totalTarget = 0
  let totalSaved = 0
  let completedCount = 0

  goals.forEach((g) => {
    totalTarget += g.targetAmount
    totalSaved += Math.min(g.targetAmount, g.savedAmount)
    if (g.savedAmount >= g.targetAmount) {
      completedCount++
    }
  })

  const progressRate = totalTarget > 0 ? totalSaved / totalTarget : 0
  const progressPercent = Math.min(100, Math.round(progressRate * 100))

  return (
    <Card className="border-border/70 shadow-xs">
      <CardHeader className="pb-3 flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-primary/10 text-primary">
            <Target className="w-5 h-5" />
          </div>
          <div>
            <CardTitle className="text-base font-semibold">Mục tiêu tiết kiệm</CardTitle>
            <p className="text-xs text-muted-foreground">
              Đã hoàn thành {completedCount}/{goals.length} mục tiêu
            </p>
          </div>
        </div>

        <Link to="/goals" className="inline-flex items-center gap-1 text-xs font-medium text-primary transition-colors hover:text-primary/80 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-sm">
            Xem tất cả <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="flex flex-wrap justify-between items-baseline gap-x-3 gap-y-1 text-xs">
          <span className="text-muted-foreground break-all">
            Đã tích lũy:{' '}
            <strong className="text-foreground font-semibold">
              {formatCurrency(totalSaved)}
            </strong>
          </span>
          <span className="text-muted-foreground break-all">
            Mục tiêu: {formatCurrency(totalTarget)}
          </span>
        </div>

        <Progress value={progressPercent} indicatorClassName="bg-primary" className="h-2.5" />

        <div className="flex flex-wrap justify-between items-center gap-x-3 gap-y-1 text-xs text-muted-foreground pt-0.5">
          <span>Tiến độ tổng thể: {progressPercent}%</span>
          <span className="break-all">Còn thiếu: {formatCurrency(Math.max(0, totalTarget - totalSaved))}</span>
        </div>
      </CardContent>
    </Card>
  )
}

