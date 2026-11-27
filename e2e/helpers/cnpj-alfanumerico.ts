const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PESOS_1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const PESOS_2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/** Valor de cada caractere no CNPJ alfanumérico: código ASCII - 48 (0-9 => 0-9; A-Z => 17-42). */
const valor = (c: string): number => c.charCodeAt(0) - 48;

function calcDv(chars: string, pesos: number[]): string {
  const soma = [...chars].reduce((total, c, i) => total + valor(c) * pesos[i], 0);
  const dv = 11 - (soma % 11);

  return String(dv >= 10 ? 0 : dv);
}

/**
 * Gera um CNPJ alfanumérico válido (14 caracteres, sem máscara): 12 caracteres [0-9A-Z]
 * (8 aleatórios, com ao menos 1 letra, + filial "0001") e 2 dígitos verificadores (módulo 11).
 */
export function generateAlphanumericCnpj(): string {
  let raiz = '';
  do {
    raiz = Array.from({ length: 8 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join('');
  } while (!/[A-Z]/.test(raiz));
  const base = `${raiz}0001`;
  const d1 = calcDv(base, PESOS_1);
  const d2 = calcDv(base + d1, PESOS_2);

  return `${base}${d1}${d2}`;
}
