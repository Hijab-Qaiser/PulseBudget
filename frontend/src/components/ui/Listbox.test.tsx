import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Listbox } from './Listbox';

function Harness({ onEscapeOutside }: { onEscapeOutside: () => void }) {
  const [v, setV] = useState<'a' | 'b' | 'c'>('a');
  return (
    <div onKeyDown={(e) => e.key === 'Escape' && onEscapeOutside()}>
      <Listbox label="Fruit" value={v} onChange={setV} options={[{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }, { value: 'c', label: 'Cherry' }]} />
      <output>{v}</output>
    </div>
  );
}

describe('Listbox', () => {
  it('supports arrows, Enter, type-ahead and an Escape that stays inside', async () => {
    const outside = vi.fn();
    const user = userEvent.setup();
    render(<Harness onEscapeOutside={outside} />);
    const box = screen.getByRole('combobox', { name: 'Fruit' });
    expect(box).toHaveAttribute('aria-expanded', 'false');

    box.focus();
    await user.keyboard('{ArrowDown}');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('option', { name: 'Apple' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(screen.getByText('c', { selector: 'output' })).toBeInTheDocument();
    expect(box).toHaveFocus();

    await user.keyboard('b');
    expect(screen.getByText('b', { selector: 'output' })).toBeInTheDocument();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    expect(outside).not.toHaveBeenCalled();
    expect(screen.getByText('b', { selector: 'output' })).toBeInTheDocument();
  });
});
