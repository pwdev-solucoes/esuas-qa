# Ler e-mail no HML (caixa descartável, convite, recuperação de senha)

O HML envia e-mail de verdade. O Mailpit do QA **não** enxerga esses e-mails; para ler convite, "Defina sua senha", recuperação de senha e avisos, use a caixa descartável do **Mail.tm / Mail.gw** pelo helper `e2e/helpers/mailgw.ts` (classe `MailgwInbox`). `e2e/helpers/mailpit.ts` só serve para a stack local de CI.

## Como funciona
- `MailgwInbox.create(prefixo)` cria uma conta `<prefixo>-<timestamp>@<domínio ativo>` e já pega o token. Tenta `https://api.mail.tm` e, se falhar, `https://api.mail.gw` (mesma API). `STG_MAILBOX_URL` força um provedor. O endereço criado é o **e-mail da conta de teste** que você cadastra no HML (profissional, Master, operador).
- `inbox.waitForMessage({ subject: /regex/i, timeoutMs })` faz polling a cada 3 s (o limite é 8 requisições por segundo por IP) até chegar a mensagem; devolve `{ subject, text, html[], from, to }`. Timeout padrão 60 s; no HML use 120–180 s.
- `MailgwInbox.extractUrl(mensagem, 'reset-password')` devolve a primeira URL do corpo cujo caminho contém o trecho (texto e HTML; troca `&amp;`). Trechos usados: `reset-password` (convite e recuperação), `setup-password` quando existir.
- `inbox.subjects()` lista os assuntos que já chegaram: use quando "o e-mail não veio" antes de dizer que não chegou.
- `inbox.dispose()` apaga a caixa ao fim (não há como restaurar). Não apague enquanto a conta ainda puder pedir recuperação de senha.

## Receita: criar conta, ler convite e definir senha
1. Crie a caixa com repetição (Mail.tm limita por IP e dá 429; Mail.gw às vezes 502):
```ts
async function createInbox(prefix: string) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try { return await MailgwInbox.create(prefix); }
    catch (e) { lastError = e; await new Promise((r) => setTimeout(r, 20_000 * attempt)); }
  }
  throw lastError;
}
```
2. Cadastre a conta no HML com `inbox.address` (nome com prefixo `E2E`).
3. O convite são **2 e-mails**: "Bem-vindo(a) ao SigSUAS" e "Defina sua senha de acesso ao SigSUAS". Espere o segundo: `waitForMessage({ subject: /defina sua senha/i, timeoutMs: 180_000 })`.
4. Abra o link em um contexto novo (`browser.newContext({ locale: 'pt-BR' })`), `waitUntil: 'commit'`, espere `input[type="password"]`, preencha **todos** os campos de senha com a senha da conta (= o próprio e-mail, `senhaDoEmail`) e envie. Confirme a tela "Senha redefinida com sucesso".
5. Grave a conta em `e2e/.auth/hml-credenciais.json` (fora do git). Exemplo completo: `e2e/tests/staging/prontuario-s0-contas-jonas.spec.ts` (`createInbox`, `definirSenhaPorConvite`), `us17-setup-operador.spec.ts`, `onboarding-organizacao-gestor.spec.ts`.

## Recuperação de senha
A tela `/auth/forgot-password` pede **e-mail** (não CPF). Peça o link, espere o e-mail da recuperação (`subject` com "senha"/"recuper"), `extractUrl(..., 'reset-password')`, defina `Nova#<e-mail>` (`senhaRedefinida` em `e2e/helpers/test-credentials.ts`). Conferiu o print do formulário antes de dizer "o e-mail não chegou": já houve falso negativo por digitar CPF num campo de e-mail.

## Conferir o conteúdo do e-mail
- Assunto, remetente, idioma (texto em português) e se o link aponta para o painel certo (Tenant `staging.esuas.pwdev.com.br`, Painel Global `staging.manager.esuas.pwdev.com.br`).
- Heurística de "inglês no e-mail" deve **ignorar URLs** (a palavra "reset" na URL deu falso "misto").
- No relatório, e-mail, assunto e link de teste saem completos (contas fictícias, sem tarja). Nunca use e-mail de pessoa real.

## Armadilhas
- 429 do Mail.tm por IP ao criar caixas e 502 do Mail.gw: espere minutos, repita com intervalo crescente; **não** repita em laço apertado.
- E-mail do convite pode demorar; não marque "não chegou" antes de `subjects()` e do timeout de 180 s.
- Um e-mail por link: abrir/usar o link de definição de senha consome o token; guarde o resultado antes de repetir.
- Caixa descartável é só do QA: não use para contas que o usuário vai operar depois sem registrar em `hml-credenciais.json`.
