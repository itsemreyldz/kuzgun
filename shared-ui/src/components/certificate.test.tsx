import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
import { bridge } from '../lib/bridge';
import { resetBridgeMock } from '../test/bridgeMock';
import { CertificateNote } from './CertificateNote';

const b = vi.mocked(bridge);

describe('the certificate in the Shield', () => {
  beforeEach(resetBridgeMock);

  it('is asked for only when opened, and names who gave it', async () => {
    b.paneCertificate.mockResolvedValue({ name: 'a.example', issuer: 'Deneme CA', from: 1_766_000_000, to: 1_774_000_000, protocol: 'TLS 1.3', page: 'https://a.example/' });
    render(<CertificateNote id="a" url="https://a.example/x" />);
    expect(b.paneCertificate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Sertifikayı göster' }));
    expect(await screen.findByText('Deneme CA')).toBeVisible();
    expect(screen.getByText('TLS 1.3')).toBeVisible();
    expect(b.paneCertificate).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('says so when nothing can be read', async () => {
    b.paneCertificate.mockResolvedValue(null);
    render(<CertificateNote id="a" url="https://a.example/x" />);
    await userEvent.click(screen.getByRole('button', { name: 'Sertifikayı göster' }));
    expect(await screen.findByText('Sertifika bilgisi alınamadı.')).toBeVisible();
  });

  it('shows nothing of the page that is being left, and can be asked again', async () => {
    b.paneCertificate.mockResolvedValue({ name: 'old.example', issuer: 'Eski CA', from: 1, to: 2, protocol: 'TLS 1.3', page: 'https://old.example/' });
    render(<CertificateNote id="a" url="https://a.example/x" />);
    await userEvent.click(screen.getByRole('button', { name: 'Sertifikayı göster' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    expect(b.paneCertificate).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Eski CA')).toBeNull();
  });
});
