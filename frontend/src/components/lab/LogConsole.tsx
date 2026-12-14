import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { fmtClock } from '../../lib/format';
import { logsToText, type LogLevel, type LogLine } from '../../lib/logs';
import { cx } from '../../lib/cx';
import { CardHeader } from '../ui/Card';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Controls';
import { Divider } from '../layout/Page';

// Restrained: the level is a short word; only warnings and errors take a colour.
const LEVEL: Record<LogLevel, { label: string; cls: string }> = {
  info: { label: 'info', cls: 'text-muted' },
  success: { label: 'ok', cls: 'text-ink' },
  warn: { label: 'warn', cls: 'text-warn' },
  error: { label: 'error', cls: 'text-bad' },
  debug: { label: 'debug', cls: 'text-quiet' },
};

type Filter = 'all' | 'issues';

/** The run's technical log: a section of the run panel, not a box of its own. */
export function LogConsole({ lines, className }: { lines: LogLine[]; className?: string }) {
  const [autoScroll, setAutoScroll] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const box = useRef<HTMLDivElement>(null);

  const issues = useMemo(() => lines.filter((l) => l.level === 'warn' || l.level === 'error'), [lines]);
  const shown = filter === 'issues' ? issues : lines;

  useEffect(() => {
    if (autoScroll && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [shown.length, autoScroll, expanded]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(logsToText(lines));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section aria-label="Technical log" className={cx('flex min-w-0 flex-col', className)}>
      <CardHeader
        title="Technical log"
        subtitle={`${lines.length} event${lines.length === 1 ? '' : 's'} · timestamped by the backend`}
        action={
          <>
            <Segmented<Filter>
              label="Log filter"
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'issues', label: <>Issues{issues.length > 0 && <span className="tabular text-warn">{issues.length}</span>}</> },
              ]}
            />
            <Divider />
            <span className="flex items-center gap-0.5">
              <Button size="sm" variant="ghost" className={cx(autoScroll && 'text-strong')} aria-pressed={autoScroll} onClick={() => setAutoScroll((v) => !v)}>
                Follow
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void copy()} disabled={lines.length === 0} aria-label="Copy log">
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button size="sm" variant="ghost" className="-mr-1.5 w-[29px] px-0" icon={expanded ? Minimize2 : Maximize2} aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} aria-label={expanded ? 'Collapse log' : 'Expand log'} />
            </span>
          </>
        }
      />
      <div
        ref={box}
        role="log"
        aria-live="polite"
        aria-label="Experiment log lines"
        tabIndex={0}
        className={cx(
          'scroll-thin scroll-fade overflow-y-auto font-mono text-[13px] leading-[1.7] focus-visible:outline-offset-[-2px]',
          expanded ? 'max-h-[560px] min-h-[320px]' : 'max-h-[220px] min-h-[120px]',
        )}
      >
        {shown.length === 0 ? (
          <p className="py-6 font-sans text-[13.5px] text-muted">
            {lines.length === 0 ? 'No log output yet. Events from the backend and the engine appear here as they happen.' : 'No warnings or errors in this log.'}
          </p>
        ) : (
          <ol>
            {shown.map((l) => (
              <li key={l.seq} className="grid grid-cols-[60px_42px_1fr] items-start gap-2">
                <time className="tabular text-quiet" dateTime={l.time ?? undefined}>{fmtClock(l.time)}</time>
                <span className={cx('font-medium', LEVEL[l.level].cls)}>{LEVEL[l.level].label}</span>
                <span className={cx('min-w-0 break-words whitespace-pre-wrap', l.level === 'error' ? 'text-strong' : 'text-ink')}>
                  <span className="text-quiet">{l.source}</span> {l.text}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
