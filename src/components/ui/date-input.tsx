import * as React from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

interface DateInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
  value: string
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void
  onClear: () => void
}

export const DateInput = React.forwardRef<HTMLInputElement, DateInputProps>(
  ({ className, value, onChange, onClear, ...props }, ref) => {
    const localRef = React.useRef<HTMLInputElement | null>(null)

    const setRefs = (node: HTMLInputElement | null) => {
      localRef.current = node
      if (typeof ref === 'function') ref(node)
      else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = node
    }

    const openPicker = () => {
      const input = localRef.current
      if (!input) return
      const pickerInput = input as HTMLInputElement & { showPicker?: () => void }
      if (pickerInput.showPicker) pickerInput.showPicker()
      else {
        input.focus()
        input.click()
      }
    }

    return (
      <div className="relative isolate w-full">
        <input
          ref={setRefs}
          type="date"
          value={value}
          onChange={onChange}
          placeholder="dd/mm/yyyy"
          className={cn(
            'date-input-native relative z-0 block h-11 w-full min-w-0 max-w-full rounded-xl border border-input bg-background pl-12 pr-3 py-2 text-base text-foreground appearance-none focus:outline-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0',
            value ? 'pr-16 sm:pr-20' : 'pr-10',
            className
          )}
          {...props}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Mở trình chọn ngày"
          onMouseDown={(event) => event.preventDefault()}
          onClick={openPicker}
          className="absolute left-1 top-1/2 z-[3] flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 dark:text-slate-300"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-[18px] w-[18px]"
          >
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        </button>
        {value && (
          <button
            type="button"
            aria-label="Xóa ngày"
            onClick={onClear}
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    )
  }
)

DateInput.displayName = 'DateInput'
