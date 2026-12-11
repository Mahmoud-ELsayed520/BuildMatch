import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';

vi.mock('../services/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({
        data: {
          subscription: {
            unsubscribe: vi.fn(),
          },
        },
      })),
    },
    from: vi.fn(),
  },
}));

import App from './App';

describe('BuildMatch Root Application', () => {
  it('renders application brand title on home route', async () => {
    render(<App />);
    await waitFor(() => {
      const brandElements = screen.getAllByText(/BuildMatch/i);
      expect(brandElements.length).toBeGreaterThan(0);
    });
  });
});
