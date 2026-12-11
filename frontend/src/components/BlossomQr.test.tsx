import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import BlossomQr from './BlossomQr';

beforeAll(() => {
  // jsdom has no ResizeObserver or WebGL; the component falls back to a flat 2D canvas without them.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

describe('BlossomQr', () => {
  it('names the link it encodes and starts on the tree view', () => {
    render(<BlossomQr value="https://champbeam.com/l/nye26" />);
    expect(screen.getByRole('group', { name: 'Voxel QR code' })).toBeInTheDocument();
    const scene = screen.getByRole('button', { name: /https:\/\/champbeam\.com\/l\/nye26/ });
    expect(scene).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/flatten it into a code a phone can scan/)).toBeInTheDocument();
  });

  it('shows no link field, because the address comes from the share result', () => {
    render(<BlossomQr value="https://champbeam.com/l/nye26" />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});
