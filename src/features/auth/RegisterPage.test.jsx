import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { USER_ROLES } from '../../constants/roles';

const { register } = vi.hoisted(() => ({ register: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ register }) }));

import { RegisterPage } from './RegisterPage';

describe('RegisterPage role selection', () => {
  it('uses the selected role supplied by an existing registration link', () => {
    render(
      <MemoryRouter
        initialEntries={[{
          pathname: '/register',
          state: { role: USER_ROLES.CONTRACTOR },
        }]}
      >
        <RegisterPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('button', { name: /أنا مقاول/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /أنا صاحب أرض/ })).toHaveAttribute('aria-pressed', 'false');
  });
});
