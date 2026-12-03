import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { formatCurrency } from '@/lib/finance'

interface CategoryExpenseItem {
  name: string
  value: number
  color: string
}

interface CategoryPieChartProps {
  data: CategoryExpenseItem[]
}

export function CategoryPieChart({ data }: CategoryPieChartProps) {
  if (data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">Phân tích chi tiêu theo danh mục</CardTitle>
        </CardHeader>
        <CardContent className="h-64 flex items-center justify-center text-sm text-muted-foreground">
          Chưa có chi tiêu nào trong tháng này
        </CardContent>
      </Card>
    )
  }

  const sortedData = [...data].sort((a, b) => b.value - a.value)
  const totalExpense = sortedData.reduce((sum, item) => sum + item.value, 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base font-semibold">Phân tích chi tiêu theo danh mục</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="h-48 sm:h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={sortedData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={52}
                outerRadius={78}
                paddingAngle={0}
                minAngle={sortedData.length > 1 ? 6 : 0}
                stroke="none"
              >
                {sortedData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip
                formatter={(value: number) => {
                  const pct = totalExpense > 0 ? ((value / totalExpense) * 100).toFixed(1) : '0.0'
                  return [`${formatCurrency(value)} (${pct}%)`, 'Số tiền']
                }}
                contentStyle={{
                  backgroundColor: 'hsl(var(--card))',
                  borderColor: 'hsl(var(--border))',
                  borderRadius: '0.75rem',
                  fontSize: '0.875rem',
                  color: 'hsl(var(--card-foreground))',
                  boxShadow: '0 10px 25px -5px rgb(0 0 0 / 0.25)',
                }}
                itemStyle={{ color: 'hsl(var(--card-foreground))' }}
                labelStyle={{ color: 'hsl(var(--card-foreground))', fontWeight: 600 }}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>

        {/* Chú thích đầy đủ tất cả danh mục */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 pt-2 border-t border-border/50">
          {sortedData.map((entry) => {
            const pct = totalExpense > 0 ? ((entry.value / totalExpense) * 100).toFixed(1) : '0.0'
            return (
              <div
                key={entry.name}
                className="flex items-center justify-between gap-2 text-xs min-w-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: entry.color }}
                  />
                  <span className="font-medium text-foreground truncate" title={entry.name}>
                    {entry.name}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

