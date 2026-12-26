import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Whether breadboard is running on this person's own computer, rather than online. */
export const HERE = typeof window !== 'undefined' && /^(localhost|127\.|\[::1\])/.test(window.location.hostname);
