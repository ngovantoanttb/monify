import React from 'react'
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  Tooltip,
  Legend,
} from 'recharts'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { formatCompactCurrency, formatCurrency } from '@/lib/finance'

interface MonthlyTrendItem {
  month: string
  income: number
  expense: number
  savings?: number
}

interface MonthlyTrendChartProps {
  data: MonthlyTrendItem[]
  year: number
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    dataKey: string
    value: number
    name: string
    color: string
  }>
  label?: string
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || !payload.length) return null

  const incomeItem = payload.find((p) => p.dataKey === 'income')
  const expenseItem = payload.find((p) => p.dataKey === 'expense')
  const savingsItem = payload.find((p) => p.dataKey === 'savings')
  const savingsValue =
    savingsItem?.value ?? (incomeItem?.value ?? 0) - (expenseItem?.value ?? 0)

  return (
    <div className="rounded-xl border border-border bg-card/95 backdrop-blur-md p-2.5 shadow-xl text-xs space-y-1.5 min-w-[155px]">
      <p className="font-semibold text-card-foreground border-b border-border/40 pb-1">{label}</p>
      {incomeItem && (
        <div className="flex items-center justify-between gap-3 font-medium text-emerald-600 dark:text-emerald-400">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
            Thu:
          </span>
          <span className="font-bold text-card-foreground">{formatCurrency(incomeItem.value)}</span>
        </div>
      )}
      {expenseItem && (
        <div className="flex items-center justify-between gap-3 font-medium text-rose-600 dark:text-rose-400">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />
            Chi:
          </span>
          <span className="font-bold text-card-foreground">{formatCurrency(expenseItem.value)}</span>
        </div>
      )}
      <div className="flex items-center justify-between gap-3 font-medium text-amber-600 dark:text-amber-400 pt-1 border-t border-border/40">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
          Tiết kiệm:
        </span>
        <span
          className={`font-bold ${
            savingsValue < 0
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-amber-600 dark:text-amber-400'
          }`}
        >
          {savingsValue > 0 ? '+' : ''}
          {formatCurrency(savingsValue)}
        </span>
      </div>
    </div>
  )
}

export function MonthlyTrendChart({ data, year }: MonthlyTrendChartProps) {
  const chartData = React.useMemo(
    () =>
      data.map((item) => ({
        ...item,
        savings: item.savings ?? item.income - item.expense,
      })),
    [data]
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base font-semibold">
          Xu hướng thu, chi & tiết kiệm năm {year}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-80 w-full sm:h-96">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="hsl(var(--border) / 0.6)"
              />
              <XAxis
                dataKey="month"
                interval={0}
                minTickGap={0}
                tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                axisLine={{ stroke: 'hsl(var(--border))' }}
                tickLine={{ stroke: 'hsl(var(--border))' }}
              />
              <YAxis
                width={54}
                tickFormatter={(val) => formatCompactCurrency(val)}
                tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                axisLine={{ stroke: 'hsl(var(--border))' }}
                tickLine={{ stroke: 'hsl(var(--border))' }}
              />
              <ReferenceLine y={0} stroke="hsl(var(--border))" />
              <Tooltip
                content={<CustomTooltip />}
                cursor={{ fill: 'hsl(var(--muted-foreground) / 0.12)', radius: 6 }}
              />
              <Legend
                verticalAlign="top"
                height={36}
                iconType="circle"
                formatter={(value) => (
                  <span className="text-xs font-medium text-foreground ml-1">{value}</span>
                )}
              />
              <Bar name="Thu" dataKey="income" fill="#10B981" radius={[4, 4, 0, 0]} />
              <Bar name="Chi" dataKey="expense" fill="#F43F5E" radius={[4, 4, 0, 0]} />
              <Line
                type="monotone"
                name="Tiết kiệm"
                dataKey="savings"
                stroke="#F59E0B"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: '#F59E0B', stroke: 'hsl(var(--card))', strokeWidth: 1.5 }}
                activeDot={{ r: 5.5, fill: '#F59E0B', stroke: 'hsl(var(--card))', strokeWidth: 2 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}

