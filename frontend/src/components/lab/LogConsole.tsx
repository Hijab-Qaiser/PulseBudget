import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Check, Copy, Maximize2, Minimize2, Terminal } from 'lucide-react';
import { fmtClock } from '../../lib/format';
import { logsToText, type LogLevel, type LogLine } from '../../lib/logs';
import { cx } from '../../lib/cx';
import { Card, CardHeader } from '../ui/Card';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Controls';

// Restrained: level is a short coloured tag, the message stays in text ink.
const LEVEL: Record<LogLevel, { label: string; cls: string }> = {
  info: { label: 'info', cls: 'text-sky-700' },
  success: { label: 'ok', cls: 'text-mint-700' },
  warn: { label: 'warn', cls: 'text-gold-800' },
  error: { label: 'error', cls: 'text-rose-700' },
  debug: { label: 'debug', cls: 'text-subtle' },
};

type Filter = 'all' | 'issues';

export function LogConsole({ lines, delay = 0 }: { lines: LogLine[]; delay?: number }) {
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
    <Card delay={delay} aria-label="Technical log" className="flex flex-col">
      <CardHeader
        title="Technical log"
        subtitle={`${lines.length} event${lines.length === 1 ? '' : 's'} · timestamped by the backend`}
        icon={Terminal}
        action={
          <>
            <Segmented<Filter>
              label="Log filter"
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'issues', label: <>Issues{issues.length > 0 && <span className="tabular ml-1 text-gold-800">{issues.length}</span>}</> },
              ]}
            />
            <Button size="sm" variant={autoScroll ? 'soft' : 'ghost'} icon={ArrowDownToLine} aria-pressed={autoScroll} onClick={() => setAutoScroll((v) => !v)}>
              Follow
            </Button>
            <Button size="sm" variant="ghost" icon={copied ? Check : Copy} onClick={() => void copy()} disabled={lines.length === 0} aria-label="Copy log">
              {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button size="sm" variant="ghost" icon={expanded ? Minimize2 : Maximize2} aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} aria-label={expanded ? 'Collapse log' : 'Expand log'} />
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
          'scroll-thin overflow-y-auto rounded-tile border border-line-soft bg-[#fcfaf7] px-3 py-2.5 font-mono text-[12px] leading-[1.7] transition-[max-height] duration-300 focus-visible:ring-2 focus-visible:ring-rose/30 focus-visible:outline-none',
          expanded ? 'max-h-[560px] min-h-[320px]' : 'max-h-[240px] min-h-[160px]',
        )}
      >
        {shown.length === 0 ? (
          <p className="py-8 text-center font-sans text-[13px] text-muted">
            {lines.length === 0 ? 'No log output yet. Events from the backend and the engine appear here as they happen.' : 'No warnings or errors in this log.'}
          </p>
        ) : (
          <ol>
            {shown.map((l) => (
              <li key={l.seq} className={cx('grid grid-cols-[60px_42px_1fr] items-start gap-2 rounded px-1', l.level === 'error' && 'bg-rose-50/60')}>
                <time className="tabular text-subtle" dateTime={l.time ?? undefined}>{fmtClock(l.time)}</time>
                <span className={cx('font-semibold', LEVEL[l.level].cls)}>{LEVEL[l.level].label}</span>
                <span className="min-w-0 break-words whitespace-pre-wrap text-plum/90">
                  <span className="text-subtle">{l.source}</span> {l.text}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Card>
  );
}
