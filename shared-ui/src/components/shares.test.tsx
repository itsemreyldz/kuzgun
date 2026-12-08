import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { bridge } from '../lib/bridge';
import { useUI } from '../store';
import { SharesRecover } from './SharesRecover';
import { SharesSetting } from './SharesSetting';

describe('recovery parts', () => {
  it('asks for the password again and shows the parts once', async () => {
    vi.spyOn(bridge, 'sharesStatus').mockResolvedValue(null);
    const create = vi.spyOn(bridge, 'sharesCreate').mockResolvedValue(['KZ-AAAA', 'KZ-BBBB', 'KZ-CCCC']);
    render(<SharesSetting />);
    fireEvent.click(screen.getByRole('button', { name: 'Parçalar oluştur' }));
    fireEvent.change(screen.getByLabelText('Onay için ana parolanız'), { target: { value: 'parolam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Parçaları oluştur' }));
    expect(await screen.findAllByTestId('share')).toHaveLength(3);
    expect(create).toHaveBeenCalledWith('parolam', 2, 3);
    fireEvent.click(screen.getByRole('button', { name: 'Parçaları sakladım' }));
    expect(screen.queryByTestId('share')).toBeNull();
    expect(screen.getByRole('button', { name: 'Parçaları geçersiz kıl' })).toBeTruthy();
  });

  it('recovers only with every field filled and a new password typed twice', async () => {
    const recover = vi.fn().mockResolvedValue(undefined);
    useUI.setState({ recoverWithShares: recover, busy: false, error: null });
    render(<SharesRecover needed={2} onBack={() => {}} />);
    const go = screen.getByRole('button', { name: 'Aç ve parolayı değiştir' });
    fireEvent.change(screen.getByLabelText('Parça 1'), { target: { value: 'KZ-1' } });
    fireEvent.change(screen.getByLabelText('Parça 2'), { target: { value: 'KZ-2' } });
    fireEvent.change(screen.getByLabelText('Yeni ana parola'), { target: { value: 'Yepyeni-uzun-parola-7!' } });
    expect(go).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Yeni ana parola (tekrar)'), { target: { value: 'Yepyeni-uzun-parola-7!' } });
    await waitFor(() => expect(go).toHaveProperty('disabled', false));
    fireEvent.click(go);
    expect(recover).toHaveBeenCalledWith(['KZ-1', 'KZ-2'], 'Yepyeni-uzun-parola-7!');
  });
});
