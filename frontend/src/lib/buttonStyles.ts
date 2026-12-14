type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
type Size = 'sm' | 'md' | 'lg';
export type ButtonVariant = Variant;
export type ButtonSize = Size;

// Shared so links and menu triggers can look exactly like <Button>.
// One primary per view (the strongest ink); everything else is a hairline or bare.
export const BUTTON_VARIANT: Record<Variant, string> = {
  primary: 'bg-strong text-sheet hover:bg-ink',
  secondary: 'border border-line-strong text-ink hover:bg-hover hover:text-strong',
  soft: 'bg-sel text-strong hover:bg-raised',
  ghost: 'text-muted hover:bg-hover hover:text-strong',
  danger: 'border border-line-strong text-bad hover:bg-bad-bg',
};

export const BUTTON_SIZE: Record<Size, string> = {
  sm: 'h-[29px] px-2.5 text-[13px] gap-1.5 rounded-ctl',
  md: 'h-[33px] px-3 text-[13.5px] gap-2 rounded-ctl',
  lg: 'h-[37px] px-4 text-[14px] gap-2 rounded-ctl',
};

export const BUTTON_BASE =
  'inline-flex select-none items-center justify-center font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45';
