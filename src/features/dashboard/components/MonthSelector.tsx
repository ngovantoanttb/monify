import React from 'react'
import { MonthPickerSheet } from '@/components/shared/MonthPickerSheet'
import { useViewPeriodStore } from '@/stores/viewPeriod'
import { Calendar, ChevronDown } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'

export function MonthSelector() {
  const { year, month, setPeriod } = useViewPeriodStore()
  const [searchParams, setSearchParams] = useSearchParams()
  const [isOpen, setIsOpen] = React.useState(false)

  React.useEffect(() => {
    const urlYear = Number(searchParams.get('year'))
    const urlMonth = Number(searchParams.get('month'))
    if (urlYear >= 2000 && urlMonth >= 1 && urlMonth <= 12 && (urlYear !== year || urlMonth !== month)) {
      setPeriod(urlYear, urlMonth)
      return
    }
    const next = new URLSearchParams(searchParams)
    if (!searchParams.get('year')) next.set('year', String(year))
    if (!searchParams.get('month')) next.set('month', String(month))
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams, setPeriod, year, month])

  const handleSelect = (nextYear: number, nextMonth: number) => {
    setPeriod(nextYear, nextMonth)
    const next = new URLSearchParams(searchParams)
    next.set('year', String(nextYear))
    next.set('month', String(nextMonth))
    setSearchParams(next)
    setIsOpen(false)
  }

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="inline-flex items-center gap-2 h-10 px-3.5 rounded-xl border bg-card hover:bg-accent text-sm font-semibold text-foreground transition-colors touch-target shadow-sm shrink-0 whitespace-nowrap"
        aria-label="Chọn kỳ tháng xem"
      >
        <Calendar className="w-4 h-4 text-primary" />
        <span>
          Tháng {month}/{year}
        </span>
        <ChevronDown className="w-4 h-4 text-muted-foreground" />
      </button>

      <MonthPickerSheet
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        year={year}
        month={month}
        onSelect={handleSelect}
      />
    </>
  )
}

