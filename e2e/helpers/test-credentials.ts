import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';

/**
 * Padrão de senha das contas criadas pelos testes no HML: a senha é o próprio e-mail da conta
 * (a caixa descartável criada para ela). Assim dá para entrar manualmente sem consultar nada.
 * Na redefinição ("Esqueci minha senha") a senha passa a ser `Nova#<e-mail>`.
 */
export const senhaDoEmail = (email: string): string => email;
export const senhaRedefinida = (email: string): string => `Nova#${email}`;

const FILE = path.resolve(__dirname, '../.auth/hml-credenciais.json');

export interface TestCredential {
  hu: string;
  painel: 'Painel do Tenant' | 'Painel Global';
  perfil: string;
  nome: string;
  cpf: string; // só dígitos
  email: string;
  senha: string;
  senhaDefinida: boolean;
  organizacao?: string;
}

/**
 * Registra (ou atualiza, por CPF) a conta em `e2e/.auth/hml-credenciais.json`.
 * A pasta `.auth/` é ignorada pelo git — nunca copie esse arquivo para relatórios.
 */
export function saveCredential(entry: TestCredential): void {
  let all: Array<TestCredential & { atualizadoEm: string }> = [];
  try {
    all = JSON.parse(readFileSync(FILE, 'utf8'));
  } catch {
    /* primeiro registro */
  }
  all = all.filter((c) => !(c.cpf === entry.cpf && c.painel === entry.painel));
  all.push({ ...entry, cpf: entry.cpf.replace(/\D/g, ''), atualizadoEm: new Date().toISOString() });
  mkdirSync(path.dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(all, null, 2) + '\n');
}
