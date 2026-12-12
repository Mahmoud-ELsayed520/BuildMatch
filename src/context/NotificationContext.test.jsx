import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationProvider, useNotification } from './NotificationContext';

function NotificationActions() {
  const { showNotification } = useNotification();

  return (
    <>
      <button onClick={() => showNotification('First notification')}>Show first</button>
      <button onClick={() => showNotification('Latest notification')}>Show latest</button>
      <button onClick={() => showNotification('Error notification', 'error')}>Show error</button>
    </>
  );
}

describe('NotificationProvider', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('keeps a newer notification visible for its full timeout', () => {
    vi.useFakeTimers();
    render(
      <NotificationProvider>
        <NotificationActions />
      </NotificationProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show first' }));
    act(() => vi.advanceTimersByTime(3000));
    fireEvent.click(screen.getByRole('button', { name: 'Show latest' }));

    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole('status')).toHaveTextContent('Latest notification');

    act(() => vi.advanceTimersByTime(3000));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('announces error notifications assertively', () => {
    render(
      <NotificationProvider>
        <NotificationActions />
      </NotificationProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show error' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Error notification');
    expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive');
  });
});
