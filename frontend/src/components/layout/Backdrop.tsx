const PAGE_KEY: Record<string, string> = { '/': 'overview', '/lab': 'lab', '/analytics': 'analytics', '/vault': 'vault' };

/** Ambient light fields + grain. Decorative only; re-arranges per screen. */
export function Backdrop({ pathname }: { pathname: string }) {
  return (
    <>
      <div className="pb-backdrop" data-page={PAGE_KEY[pathname] ?? 'overview'} aria-hidden>
        <div className="pb-field pb-field--lavender"><span /></div>
        <div className="pb-field pb-field--blush"><span /></div>
        <div className="pb-field pb-field--teal"><span /></div>
        <div className="pb-field pb-field--peach"><span /></div>
      </div>
      <div className="pb-grain" aria-hidden />
    </>
  );
}
