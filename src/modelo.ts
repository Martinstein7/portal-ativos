// ─── Nome curto de modelo para as tabelas ───────────────────────────────────────
// A planilha guarda o nome completo da Locadora (ex.: "NOTEBOOK LENOVO THINKBOOK 14
// CORE I5 SSD 256GB 16GB RAM"); na tela mostramos só o essencial ("ThinkBook 14 i5").
// Nomes que não reconhecemos voltam como estão.

const MONITOR_BRANDS: [RegExp, string][] = [
  [/\bAOC\b/, 'AOC'], [/\bSAMSUNG\b/, 'Samsung'], [/\bLENOVO\b/, 'Lenovo'], [/\bDELL\b/, 'Dell'],
  [/\bLG\b/, 'LG'], [/\bACER\b/, 'Acer'], [/\bPHILIPS\b/, 'Philips'], [/\bPOSITIVO\b/, 'Positivo'],
];

function shortNotebook(s: string): string | null {
  const mac = /MACBOOK\s+(?:PRO|AIR)?\s*(?:\d+\s+)?(M\d)(\s+PRO|\s+MAX)?/.exec(s);
  if (mac) return `MacBook ${mac[1]}${mac[2] ? ' ' + mac[2].trim()[0] + mac[2].trim().slice(1).toLowerCase() : ''}`;

  const line = /THINKBOOK\s+(\d+)/.exec(s) ? `ThinkBook ${/THINKBOOK\s+(\d+)/.exec(s)![1]}`
    : /THINKPAD\s+(E\d+)/.exec(s) ? /THINKPAD\s+(E\d+)/.exec(s)![1]
    : /\b(V\d{2})\b/.exec(s) ? /\b(V\d{2})\b/.exec(s)![1]
    : null;
  const cpu = /CORE\s+(I\d)/.exec(s)?.[1].toLowerCase() || /AMD\s+(R\d)/.exec(s)?.[1];
  if (!line && !cpu) return null;
  return [line, cpu].filter(Boolean).join(' ');
}

function shortPhone(s: string): string | null {
  const moto = /MOTO\s+([A-Z]\d+)(\s+PLAY|\s+POWER)?/.exec(s);
  if (moto) return `Moto ${moto[1]}${moto[2] ? ' ' + moto[2].trim()[0] + moto[2].trim().slice(1).toLowerCase() : ''}`;
  const galaxy = /GALAXY\s+([A-Z]\d+[A-Z]?)/.exec(s);
  if (galaxy) return `Galaxy ${galaxy[1].replace(/S$/, 's')}`;
  return null;
}

function shortMonitor(s: string): string | null {
  const brand = MONITOR_BRANDS.find(([re]) => re.test(s))?.[1];
  // Tamanho = número solto entre 18 e 35 (ignora códigos como M2470SWH2 ou P2222H)
  const size = [...s.matchAll(/(?<![\w,.])(\d{2}(?:[.,]\d)?)(?![\w])/g)]
    .map(m => m[1]).find(n => { const v = parseFloat(n.replace(',', '.')); return v >= 18 && v <= 35; });
  if (!brand && !size) return null;
  const extra = /THINKVISION/.test(s) ? ' ThinkVision' : /GAMER/.test(s) ? ' Gamer' : '';
  return [brand ? brand + extra : null, size ? `${size.replace('.', ',')}"` : null].filter(Boolean).join(' ');
}

export function shortModel(model: string): string {
  const s = (model || '').toUpperCase().trim();
  if (!s || s === '-') return model || '-';
  const short = /NOTEBOOK|MACBOOK/.test(s) ? shortNotebook(s)
    : /SMARTPHONE|CELULAR|MOTO |GALAXY/.test(s) ? shortPhone(s)
    : /MONITOR/.test(s) ? shortMonitor(s)
    : null;
  return short || model;
}
