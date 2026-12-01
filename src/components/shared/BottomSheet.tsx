import React from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

interface BottomSheetProps {
  isOpen: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  footer?: React.ReactNode
}

export function BottomSheet({ isOpen, onClose, title, children, footer }: BottomSheetProps) {
  React.useEffect(() => {
    if (!isOpen) return
    const prevOverflow = document.body.style.overflow
    const prevTouchAction = document.body.style.touchAction
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevOverflow
      document.body.style.touchAction = prevTouchAction
    }
  }, [isOpen])

  if (!isOpen) return null

  const content = (
    <div
      className="fixed inset-0 z-[70] w-full h-full bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 pt-4 pb-[max(6rem,calc(env(safe-area-inset-bottom)+5rem))] md:p-4 overflow-hidden overscroll-contain"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          'bg-card w-full max-w-lg rounded-2xl shadow-2xl border border-border/60 flex flex-col max-h-[calc(100dvh-7.5rem)] md:max-h-[85dvh] overflow-hidden animate-in fade-in zoom-in-95 duration-200 box-border'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Header */}
        <div className="shrink-0 px-4 sm:px-5 pt-3.5 md:pt-4 pb-3 border-b">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-foreground truncate">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted active:bg-muted/80 transition-colors shrink-0 -mr-1"
              aria-label="Đóng"
            >
              <X className="w-5 h-5 sm:w-6 sm:h-6" strokeWidth={2.5} />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          className={cn(
            'flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-4 sm:px-5 pt-4',
            footer ? 'pb-4' : 'pb-5'
          )}
        >
          <div className="w-full min-w-0">{children}</div>
        </div>

        {/* Optional Pinned Footer */}
        {footer && (
          <div className="shrink-0 border-t bg-card px-4 sm:px-5 py-3 md:py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  )

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body)
  }

  return content
}
