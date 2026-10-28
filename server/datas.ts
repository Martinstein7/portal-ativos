// ─── Datas vindas do portal → colunas "date" do banco ───────────────────────────
import { HttpError } from './auth';

// O portal manda AAAA-MM-DD (campos de data) ou DD/MM/AAAA (data de hoje); '-' = sem data
export function toDbDate(text: string | undefined): string | null {
  const t = (text || '').trim();
  if (!t || t === '-') return null;
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  const iso = br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : t;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new HttpError(400, `Data inválida: "${t}". Use DD/MM/AAAA.`);
  return iso;
}
