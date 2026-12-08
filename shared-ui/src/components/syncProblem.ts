// What went wrong between two devices, in words.

import { tx } from '../lib/lang';
import { toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';

const PROBLEMS: Record<string, string> = {
  get sync_unreachable() {
    return tx('Cihaza ulaşılamadı. İki cihaz aynı ağda mı, güvenlik duvarı izin veriyor mu?');
  },
  get sync_refused() {
    return tx('Diğer cihaz kodu kabul etmedi veya bağlantı kesildi.');
  },
  get wrong_code() {
    return tx('Kod bu paketi açmıyor.');
  },
  get invalid_input() {
    return tx('Bağlantıyı ve kodu kontrol edin. Yalnız kendi ağınızdaki cihazlarla eşleşilir.');
  },
  get corrupted() {
    return tx('Bu bir KUZGUN eşitleme paketi değil veya dosya bozuk.');
  },
  get unsupported_version() {
    return tx('Veri daha yeni bir KUZGUN sürümünden geliyor; önce bu cihazı güncelleyin.');
  },
};

export const problem = (e: unknown) => {
  const err = toCmdError(e);
  return PROBLEMS[err.code] ?? errorText(err.code, err.message);
};
