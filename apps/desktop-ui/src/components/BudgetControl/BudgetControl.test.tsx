import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BudgetControl, type BudgetValues } from './BudgetControl';
import styles from './BudgetControl.module.scss';

function Harness({
  initial,
  onImmediateChange,
  onCommit,
}: {
  initial: BudgetValues;
  onImmediateChange?: (value: BudgetValues) => void;
  onCommit?: (value: BudgetValues) => void;
}) {
  const [value, setValue] = useState<BudgetValues>(initial);
  return (
    <BudgetControl
      value={value}
      onChange={setValue}
      onImmediateChange={onImmediateChange}
      onCommit={onCommit}
    />
  );
}

describe('BudgetControl — immediate saves carry the new value', () => {
  it('hands the 15-minute default to onImmediateChange when Limited is picked', async () => {
    const user = userEvent.setup();
    const onImmediateChange = vi.fn();
    render(
      <Harness
        initial={{ maxToolCallsPerTurn: 5, maxDurationSeconds: null }}
        onImmediateChange={onImmediateChange}
      />
    );

    await user.click(screen.getByRole('radio', { name: 'Limited' }));

    expect(onImmediateChange).toHaveBeenCalledTimes(1);
    expect(onImmediateChange).toHaveBeenCalledWith({
      maxToolCallsPerTurn: 5,
      maxDurationSeconds: 900,
    });
  });

  it('hands null to onImmediateChange when Unlimited is picked', async () => {
    const user = userEvent.setup();
    const onImmediateChange = vi.fn();
    render(<Harness initial={{ maxDurationSeconds: 900 }} onImmediateChange={onImmediateChange} />);

    await user.click(screen.getByRole('radio', { name: 'Unlimited' }));

    expect(onImmediateChange).toHaveBeenCalledWith({ maxDurationSeconds: null });
  });

  it('hands the converted seconds to onImmediateChange when the unit changes', async () => {
    const user = userEvent.setup();
    const onImmediateChange = vi.fn();
    // 900s displays as 15 minutes; switching the unit to hours means 15 hours.
    render(<Harness initial={{ maxDurationSeconds: 900 }} onImmediateChange={onImmediateChange} />);

    await user.selectOptions(screen.getByRole('combobox'), 'hours');

    expect(onImmediateChange).toHaveBeenCalledWith({ maxDurationSeconds: 15 * 3600 });
  });

  it('commits the typed value on blur', () => {
    const onCommit = vi.fn();
    render(<Harness initial={{}} onCommit={onCommit} />);
    const input = screen.getByPlaceholderText('1000');

    fireEvent.change(input, { target: { value: '12' } });
    fireEvent.blur(input);

    expect(onCommit).toHaveBeenCalledWith({ maxToolCallsPerTurn: 12 });
  });
});

// jsdom lays nothing out and vitest does not inject CSS modules, so the run
// time row is checked two ways: the markup carries the classes, and the
// stylesheet gives them one-line sizing. The amount box used to render as a
// tall square, with the unit picker wrapped onto its own line.
const scss = readFileSync(join(__dirname, 'BudgetControl.module.scss'), 'utf8');
const block = (selector: string): string => {
  const start = scss.indexOf(`\n${selector} {`);
  expect(start, `${selector} rule`).toBeGreaterThanOrEqual(0);
  return scss.slice(start, scss.indexOf('\n}', start));
};

describe('BudgetControl — run time limit row', () => {
  it('leads the row with the amount box, followed by the unit picker', () => {
    render(<Harness initial={{ maxDurationSeconds: 900 }} />);
    const amount = screen.getByRole('spinbutton', { name: 'Run time limit amount' });
    const unit = screen.getByRole('combobox', { name: 'Run time limit unit' });
    const row = unit.closest('div');

    expect(row).toHaveClass(styles.durationInputRow);
    expect(row?.firstElementChild).toContainElement(amount);
    expect(amount.parentElement).toHaveClass(styles.durationValueInput);
  });

  it('sizes the amount box by width alone, since its container is a column', () => {
    const rule = block('.durationValueInput');
    expect(rule).toMatch(/width: 80px;/);
    expect(rule).toMatch(/flex: none;/);
  });

  it('keeps the amount box and the unit picker on one line', () => {
    const rule = block('.durationInputRow');
    expect(rule).toMatch(/flex-wrap: nowrap;/);
    expect(rule).toMatch(/> :first-child \{[^}]*flex: none;/);
  });
});
