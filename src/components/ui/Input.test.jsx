import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Input } from './Input';

describe('Input', () => {
  it('associates validation errors with the invalid field', () => {
    render(<Input label="Email" name="email" error="Enter a valid email address" />);

    const input = screen.getByRole('textbox', { name: 'Email' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a valid email address');
  });

  it('preserves existing descriptions and associates helper text', () => {
    render(
      <>
        <p id="external-description">Used for account recovery</p>
        <Input
          label="Email"
          name="email"
          helperText="Use your work email"
          aria-describedby="external-description"
        />
      </>,
    );

    const input = screen.getByRole('textbox', { name: 'Email' });
    expect(input).toHaveAccessibleDescription('Used for account recovery Use your work email');
  });
});
