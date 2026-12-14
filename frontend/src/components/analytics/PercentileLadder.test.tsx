import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PercentileLadder } from './PercentileLadder';

const latency = { count: 8000, min: 2.2, mean: 20, stddev: 15, p50: 13.5, p90: 27.1, p95: 59.2, p99: 113, p999: 183, max: 247 };

describe('PercentileLadder', () => {
  it('keeps the deadline label inside the track when the deadline is the largest value', () => {
    // The scale ends at 1.3 × the deadline, so its marker sits near the right edge:
    // a label hanging to the right of the line would overflow the card (and a phone viewport).
    render(<PercentileLadder latency={latency} deadlineUs={1000} />);
    const label = screen.getByText('Deadline 1.00 ms');
    expect(label).toHaveClass('right-1');
    expect(label).not.toHaveClass('left-1');
  });

  it('hangs the deadline label to the right of its line when there is room', () => {
    render(<PercentileLadder latency={{ ...latency, max: 50_000, p999: 20_000 }} deadlineUs={100} />);
    expect(screen.getByText('Deadline 100 µs')).toHaveClass('left-1');
  });
});
