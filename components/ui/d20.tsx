import type { SVGProps } from "react";

/** Icona d20 (stile lucide: tratto, currentColor) usata come logo dell'app. */
export function D20({
  size = 24,
  strokeWidth = 2,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number; strokeWidth?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...props}
    >
      <path d="M12 2 21 7v10l-9 5-9-5V7z" />
      <path d="M12 6.5 17.2 15.5H6.8z" />
      <path
        d="M12 2v4.5M3 7l9-.5 9 .5M3 7l3.8 8.5M21 7l-3.8 8.5M3 17l3.8-1.5M21 17l-3.8-1.5M12 22l-5.2-6.5M12 22l5.2-6.5"
        strokeWidth={strokeWidth * 0.6}
      />
    </svg>
  );
}
