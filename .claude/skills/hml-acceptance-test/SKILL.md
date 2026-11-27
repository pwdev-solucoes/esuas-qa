---
name: hml-acceptance-test
description: Testa uma HU (história de usuário) no HML/staging do SigSUAS e gera o relatório padrão (HTML com prints, um resultado por CA). Use quando o usuário pedir para testar/validar/aceitar uma HU no HML, passando o texto do chamado GLPI. Também monta o relatório de pendências em formato claro para o P.O. (do que se trata, como reproduzir, pergunta A/B, prints com contexto) e gera o PDF. Orquestra subagentes baratos e mantém o relatório no padrão da HU #11223.
---

# Teste de aceite de HU no HML

Padrão único para testar uma HU no HML. Referência de resultado final: `docs/relatorios/2026-10-16/RELATORIO_HU-11223_2026-10-16.html` (se existir localmente).

## Regras (valem para todos os agentes)

1. **Só HML.** Credenciais em `.env.staging` (`STG_*`). Só as credenciais **reais** do Super Admin (`STG_ADMIN_*`) nunca aparecem em relatório, print ou log.
2. **Sem tarjas, sem máscara.** Os dados das contas de teste são todos fictícios (CPF gerado, e-mail descartável, senha de teste): prints, `resultado-*.json` e relatório levam CPF, e-mail e senha **completos**. Nunca use `mask` no screenshot nem `***` nos registros. (Decisão do usuário, 19/10/2026.)
3. **Senha das contas de teste = o próprio e-mail da conta** (`senhaDoEmail`); após redefinição, `Nova#<e-mail>` (`senhaRedefinida`) — `e2e/helpers/test-credentials.ts`. Toda conta criada vai para `e2e/.auth/hml-credenciais.json` (fora do git) via `saveCredential`, para o tester entrar manualmente e conferir.
4. **Nada destrutivo.** Não alterar perfis, papéis, permissões nem mapa CBO. Só criar massa prefixada com `STG_DATA_PREFIX` (`E2E`) e restaurar o que alterar. Não há exclusão de organização pela UI: liste a massa criada no relatório.
5. **Não inventar resultado.** Cada CA termina em: `passou`, `parcial`, `nao_executado` (sem caminho no produto/ambiente) ou `falhou`. "Passou só em teste automatizado do repo" não é evidência de HML.
6. **Divergência CA × produto vai para o P.O.**, não é "ajustada" pelo tester. Cada divergência: o que se vê, por quê (código/permissão), efeito, pergunta objetiva.
7. **Specs ficam em `e2e/tests/staging/`**, commitáveis; **relatórios e prints ficam em `docs/relatorios/`** (ignorado pelo git). Não commitar nem dar push sem o usuário pedir.
8. HML: sessão do admin cai em poucos minutos (refazer login), evento `load` não dispara (`waitUntil: 'commit'` + esperar elementos), telas sem `data-testid` (usar role/texto), Mail.tm limita por IP (429; há fallback Mail.gw), e-mails reais via `MailgwInbox` (receita completa de criar caixa, ler convite/recuperação de senha e definir senha em `references/email-hml.md`).

## Antes de testar ou documentar (obrigatório, pedido do usuário em 04/11/2026)

1. **Confira se tudo está atualizado, MCP e repos, e anote as versões no relatório.**
   - MCP `hu-generator-suas`: rode `acervo_status` (contagem de HUs, entregues × em andamento, lacunas). O clone do MCP está em `repos/hu-generator-suas-mcp` (`git fetch` e veja se está atrás do remoto). HU "em andamento" ou ausente: use as vizinhas e diga isso no item.
   - Repos `repos/api`, `repos/client`, `repos/admin`: `git fetch --quiet` e `git rev-list --count HEAD..@{u}` (commits atrás). Não faça `git pull` sem o usuário pedir. Para cada arquivo que sustenta um achado, `git diff --stat HEAD..@{u} -- <arquivo>`: se mudou ou sumiu no remoto, **leia a versão nova** (`git show @{u}:<arquivo>`) e registre as duas.
   - Se o local está atrás, o item leva o aviso "código analisado no commit <hash> de <data>; o remoto mudou". Na prática (04/11/2026): `api` 87 commits atrás e `client` 53; a página que explicava o item 48 foi removida do remoto (Sprint 26) e o defeito pode já estar corrigido. A versão publicada no HML é outra incógnita: diga que não se sabe e confirme antes de fechar o item.
2. **Leia o código antes de documentar** defeito ou pergunta ao P.O.: front (`repos/client/src`, locales em `src/locales/pt-br`) e API (`routes/api`, controller, request, service). Registre `arquivo:linha` em `causa_no_codigo`. Só então escreva "defeito". Exemplos de hoje em que a leitura evitou um falso defeito: o drawer de anotação mostra "Função não informada" apenas **antes de escolher a unidade** (item 6); o drawer "Incluir integrante" passa `can-link=false` de propósito e exige **parentesco** para habilitar "Incluir na composição" (S2-N23).
3. **Pesquise a fundo no MCP** (ver abaixo) e cite HU, CA e RN pelo número.
4. **Teste de verdade antes de escrever "não tentado"**: se a tela não deixa, tente pela API com a sessão do mesmo perfil e registre status e corpo. Restaure o que mudar e liste a massa. Perfil, papel, permissão e lotação só com autorização expressa.

### Como pesquisar no MCP `hu-generator-suas`
- Roteiro: `search_modules(tema)` → `get_module(slug, sections=["dados"|"regras"|…])` (rotas, permissões, campos obrigatórios, fluxos); `search_user_stories(tema)` (busca em história, RN e CA) ou `list_user_stories(filtros)` → `get_user_story(ticket, sections)`; `get_business_rule(id)`; `lookup_glossary(termo)`; `acervo_status()`.
- Peça só as `sections` necessárias e use `limit`; fichas grandes voltam como sumário. Resource `hu-generator://_index` é o índice navegável.
- Pesquise a HU do item **e as vizinhas** (ex.: troca de unidade #10618, pesquisa de pessoas #9759, vínculo #10660, composição #10620). Quando o código e o CA divergem, a divergência vai para o P.O. com os dois textos.
- Nome exato de botão, mensagem e campo vem do print e do `locales/pt-br`, não do MCP: o MCP diz a regra, o código diz o texto.

## Prints com contexto (obrigatório)
Todo print precisa mostrar ou legendar **de onde** se está: conta e perfil logados, ambiente (HML), organização, URL ou caminho de menu, família/pessoa aberta. Receita e modelo de legenda em `references/relatorio-pendencias.md` ("Prints com contexto"). Um print por conta mostrando o login feito. Sem contexto, o print não entra no relatório.

## Antes de começar e ao terminar
- **Consulte o MCP `hu-generator-suas` antes de escrever o plano** (ele tem as HUs, regras, módulos e glossário do SigSUAS): `search_user_stories` (a HU e as HUs relacionadas, ex.: cadastro de Profissional = #9357), `get_user_story` (CAs/RNs), `get_module` (rotas, permissões, campos obrigatórios, fluxos) e `lookup_glossary`. Ele diz quem pode fazer o quê (ex.: só o Master cadastra Profissional) e quais campos são obrigatórios (nome da mãe, endereço, ocupação), o que evita chutar tela e formulário. Se a HU testada não estiver no acervo, use as HUs vizinhas e o módulo.
- **Leia `references/conhecimento-hml.md`** (rotas, telas e armadilhas do HML) antes de escrever specs.
- **Ao terminar cada HU, atualize esta skill**: acrescente em `conhecimento-hml.md` rotas/telas novas e lições; ajuste as regras ou os agentes se o fluxo mudou. Isso é obrigatório (pedido do usuário, 19/10/2026).
- **Status só `passou` quando o resultado bate com o texto do CA**: mensagem, valor salvo e item testado conferidos no print/JSON. Recusa que funciona com mensagem diferente do CA = `parcial` (com o texto real). CA que a interface não permite executar (ex.: calendário que bloqueia data futura, tela somente leitura) = `nao_executado` com o motivo, e a pergunta vai para o P.O.
- Antes de marcar `falhou` ou `nao_executado`, **abra o print** do ponto da falha e confira a tela/menu real; rota ou campo chutado é erro do teste, não do produto.

## Fluxo

1. **Entrada**: texto do chamado (HU, CAs, RNs) e, se houver, PDF de evidências do dev (`HU-<n>-evidencias-*.pdf`). Crie `docs/relatorios/dados/HU-<n>-plano.md` com: CAs, RNs, o que cada CA exige de dado/perfil, e **quais CAs são testáveis por UI/API/e-mail no HML** e quais não (e por quê).
2. **Specs** — agente `hml-spec-writer` escreve 1 spec por grupo de CAs em `e2e/tests/staging/hu<n>-*.spec.ts`, reaproveitando `helpers/` (`mailgw`, `cpf`, `cnpj`, `platform-updates`) e o padrão de `us16-ca03.spec.ts` (`shot()`, `registra()`, `resultado-*.json`, evidências em `docs/relatorios/evidencias/hu<n>-caNN/`).
3. **Execução** — agente `hml-executor` roda `cd e2e && npx playwright test --project=staging tests/staging/hu<n>-*.spec.ts`, corrige flakiness de seletor/espera (não de asserção), e devolve tabela CA → status + observações + achados (textos em inglês, 500 em vez de 4xx, etc.). Se um CA falhar de verdade, **reporta como `falhou`**, não mascara.
4. **Relatório** — agente `hml-report-writer` monta `docs/relatorios/dados/HU-<n>.json` (schema em `references/schema-relatorio.md`) e roda `python3 scripts/gerar-relatorio-hml.py docs/relatorios/dados/HU-<n>.json`. Gera dois HTMLs: completo (prints embutidos) e `_links`.
5. **Revisão (você, modelo principal)**: confira cada status contra o `resultado-*.json` e os prints; confira que nenhum CA virou "passou" sem evidência; confira ortografia PT-BR. Só então entregue ao usuário: tabela CA × status, pontos para o P.O., pendências de limpeza.
6. **Fechamento no GLPI** (comentário/validação) só se o usuário pedir; ver skill `glpi-evidence-validation`.

## Custo e divisão dos agentes (rápido e barato)

Tudo que é leitura, execução e descrição de imagem roda em **haiku**, **em paralelo** (uma mensagem com várias chamadas de agente; um agente por spec, por tema de código ou por lote de ~8 prints):

| Agente | Modelo | Faz |
|---|---|---|
| `hml-code-reader` | haiku | lê código (front + API), MCP, confere atualização dos repos |
| `hml-executor` | haiku | roda a spec no HML, devolve tabela, prints e massa |
| `hml-image-reviewer` | haiku | olha os prints, descreve a tela, confere contexto e legenda |
| `hml-report-writer` | haiku | monta JSON do relatório e os blocos "claros" |
| `hml-spec-writer` | sonnet | escreve Playwright robusto (em haiku gera retrabalho) |

O modelo principal só planeja, dispara em paralelo, revisa e entrega. Haiku não decide status nem conclui defeito: devolve fatos; o principal confere cada status contra JSON e prints e amostra 3 itens ponta a ponta. Se um lote de texto voltar fraco (termo sem explicar, passo inventado), refaça com sonnet só esse lote. Não leia PDFs/relatórios grandes no contexto principal: peça resumo ao agente. Em 04/11/2026 os blocos "claros" foram escritos com sonnet; o padrão daqui em diante é haiku com revisão.

## Relatório de pendências (lista grande de itens)
Para varreduras com dezenas de itens para o P.O., use o formato claro (do que se trata, como reproduzir, o que acontece, o que deveria, pergunta A/B, detalhes técnicos recolhidos) e o gerador `scripts/relatorio-pendencias.py` + PDF `scripts/gerar-pdf-relatorio.mjs`. Tudo em `references/relatorio-pendencias.md`.

## Estrutura do relatório (padrão)

RESUMO (status + números) → RESULTADO (tabela CA) → PONTO PARA O P.O. (se houver) → PASSO A PASSO (por CA, com prints e saídas de API) → OBSERVAÇÕES (não testado, achados, condições do HML, massa a limpar).
