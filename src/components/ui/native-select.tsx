import * as React from "react"
import { IconChevronDownFilled } from "@tabler/icons-react"

import { cn } from "@/lib/utils"

/** A native <select> styled like Input, with room for its chevron so long options never run into it. */
function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <span className="relative inline-flex w-full">
      <select
        data-slot="native-select"
        className={cn(
          "h-8 w-full min-w-0 appearance-none truncate rounded-md border border-input bg-transparent py-1 pr-8 pl-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30",
          className
        )}
        {...props}
      >
        {children}
      </select>
      <IconChevronDownFilled aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  )
}

export { NativeSelect }
