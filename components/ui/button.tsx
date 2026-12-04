import { cn } from "@/lib/utils";
import Link from "next/link";
import type { ComponentProps } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg" | "icon";

const base =
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl font-medium transition-all duration-150 select-none active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/25 [&_svg]:shrink-0";

const variants: Record<Variant, string> = {
  primary:
    "bg-accent text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_6px_18px_-8px_var(--color-accent)] hover:bg-accent-hover hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_10px_24px_-8px_var(--color-accent)]",
  secondary:
    "bg-surface border border-border text-text shadow-card hover:border-border-strong hover:bg-surface-2",
  ghost: "text-text-muted hover:text-text hover:bg-surface-2",
  danger: "bg-danger text-white shadow-card hover:brightness-110",
};

const sizes: Record<Size, string> = {
  sm: "h-8 text-sm px-3 [&_svg]:size-4",
  md: "h-10 text-sm px-4 [&_svg]:size-4",
  lg: "h-12 text-base px-6 [&_svg]:size-5",
  icon: "size-9 [&_svg]:size-[18px]",
};

interface ButtonOwnProps {
  variant?: Variant;
  size?: Size;
}

export function buttonClass({
  variant = "primary",
  size = "md",
  className,
}: ButtonOwnProps & { className?: string } = {}) {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ButtonOwnProps & ComponentProps<"button">) {
  return <button className={buttonClass({ variant, size, className })} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  size = "md",
  className,
  href,
  ...props
}: ButtonOwnProps & ComponentProps<typeof Link>) {
  return (
    <Link href={href} className={buttonClass({ variant, size, className })} {...props} />
  );
}
