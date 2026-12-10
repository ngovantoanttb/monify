import * as React from 'react'
import { cn } from '@/lib/utils'

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>

const DATE_LIKE_TYPES = new Set(['date', 'time', 'datetime-local', 'month'])

const Input = React.forwardRef<HTMLInputElement, InputProps>(({ className, type, ...props }, ref) => {
  const isDateLike = type ? DATE_LIKE_TYPES.has(type) : false
  const localRef = React.useRef<HTMLInputElement | null>(null)

  const setRefs = React.useCallback(
    (node: HTMLInputElement | null) => {
      localRef.current = node
      if (typeof ref === 'function') ref(node)
      else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = node
    },
    [ref]
  )

  const openPicker = () => {
    const input = localRef.current
    if (!input) return
    const pickerInput = input as HTMLInputElement & { showPicker?: () => void }
    if (pickerInput.showPicker) {
      pickerInput.showPicker()
    } else {
      input.focus()
      input.click()
    }
  }

  if (isDateLike) {
    return (
      <div className="relative isolate w-full">
        <input
          type={type}
          className={cn(
            'date-native-input relative z-0 block h-11 w-full min-w-0 max-w-full box-border rounded-lg border border-input bg-background pl-12 pr-3 py-2 text-base text-left appearance-none focus:outline-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 touch-target',
            className
          )}
          ref={setRefs}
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
      </div>
    )
  }

  return (
    <input
      type={type}
      className={cn(
        isDateLike ? 'block text-left appearance-none' : 'flex',
        'h-11 w-full min-w-0 max-w-full box-border rounded-lg border border-input bg-background px-3 py-2 text-base file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 touch-target',
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Input.displayName = 'Input'

export { Input }
