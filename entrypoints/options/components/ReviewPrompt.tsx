import { useReviewPrompt } from '@extport/sdk/react'
import { Star, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { FEEDBACK_URL, reviewPrompt } from '@/lib/review'

export function ReviewPrompt() {
  const { visible, canSnooze, reviewUrl } = useReviewPrompt(reviewPrompt)

  if (!visible || !reviewUrl) {
    return null
  }

  return (
    <div
      role="region"
      aria-label="Review Input Translator"
      className="bg-card text-card-foreground relative flex flex-col gap-3 rounded-lg border px-4 py-3"
    >
      <div className="flex items-start gap-3 pr-8">
        <Star className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
        <div className="space-y-0.5 text-sm">
          <p className="font-medium">Enjoying Input Translator?</p>
          <p className="text-muted-foreground">
            Built and maintained by an indie developer. If Input Translator has
            been saving you time, a quick review on the store really helps!
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-8">
        <Button size="sm" asChild>
          <a
            href={reviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void reviewPrompt.markReviewed()}
          >
            Leave a Review
          </a>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer">
            Send Feedback
          </a>
        </Button>
        {canSnooze && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void reviewPrompt.snooze()}
          >
            Later
          </Button>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => void reviewPrompt.dismiss()}
        aria-label="Dismiss review prompt"
        title="Don't ask again"
        className="absolute top-2 right-2"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  )
}
