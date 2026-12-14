type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
type Size = 'sm' | 'md' | 'lg';
export type ButtonVariant = Variant;
export type ButtonSize = Size;

// Shared so links and menu triggers can look exactly like <Button>.
// Pill shapes + a spring "press" are part of the PulseBudget language.
export const BUTTON_VARIANT: Record<Variant, string> = {
  primary: 'bg-brand-solid text-white disabled:opacity-45',
  secondary: 'bg-white/70 text-plum ring-1 ring-plum/[0.09] backdrop-blur-md shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(55_36_92/0.06)] hover:bg-white hover:ring-plum/15',
  soft: 'bg-rose-50/90 text-rose-700 ring-1 ring-rose/15 hover:bg-rose-100',
  ghost: 'text-muted hover:text-plum hover:bg-white/60',
  danger: 'bg-white/70 text-rose-700 ring-1 ring-rose/30 backdrop-blur-md hover:bg-rose-50 hover:ring-rose/50',
};

export const BUTTON_SIZE: Record<Size, string> = {
  sm: 'h-8 px-3.5 text-[13px] gap-1.5 rounded-full',
  md: 'h-10 px-4.5 text-[14px] gap-2 rounded-full',
  lg: 'h-12 px-6 text-[15px] gap-2 rounded-full',
};

export const BUTTON_BASE =
  'press inline-flex select-none items-center justify-center font-semibold tracking-[-0.01em] whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50';
