// How the vault opens here, guest sessions, and downloads around the lock.
import { call } from './ipc';
import type { AtLock, UsageStatus, VaultView } from './types';

export const usageCalls = {
  usageStatus: () => call<UsageStatus>('usage_status'),
  usageCreate: () => call<VaultView>('usage_create'),
  usageOpen: () => call<VaultView>('usage_open'),
  usageToStandard: (password: string) => call<UsageStatus>('usage_to_standard', { password }),
  usageToProtected: (password: string) => call<VaultView>('usage_to_protected', { password }),
  usageCode: () => call<string>('usage_code'),
  usageRecover: (code: string, newPassword: string | null) => call<VaultView>('usage_recover', { code, newPassword }),
  usageSetAside: () => call<void>('usage_set_aside'),
  guestStart: () => call<void>('guest_start'),
  guestOpen: () => call<VaultView>('guest_open'),

  downloadPause: (id: number) => call<void>('download_pause', { id }),
  downloadResumable: (id: number) => call<boolean>('download_resumable', { id }),
  downloadsAtLock: () => call<AtLock>('downloads_at_lock'),
  downloadsAtLockSet: (choice: AtLock) => call<void>('downloads_at_lock_set', { choice }),
};
