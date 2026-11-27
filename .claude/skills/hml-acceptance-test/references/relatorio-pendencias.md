# Relatório de pendências (varredura de itens do HML)

Padrão criado em 03–04/11/2026 a pedido do usuário, a partir do relatório de pendências do Prontuário. Serve para uma lista grande de itens (dúvidas e defeitos de várias HUs) que precisa chegar ao P.O. e ao time **entendível por quem não viu o teste**. Para uma HU só, use o fluxo normal da skill (`gerar-relatorio-hml.py`).

## Pipeline

| Etapa | Quem | Modelo | Saída |
|---|---|---|---|
| 0. Conferir se tudo está atualizado (MCP + repos) | principal | — | registro de commits/versões (ver SKILL.md, "Antes de testar") |
| 1. Ler o código e o MCP do item | `hml-code-reader` (1 por tema, em paralelo) | haiku | arquivo:linha, regra, HU/CA, se o remoto mudou |
| 2. Executar o teste real no HML | `hml-executor` (1 por spec, em paralelo) | haiku | `resultado-*.json`, prints, massa criada |
| 3. Analisar os prints | `hml-image-reviewer` (1 por lote de prints, em paralelo) | haiku | o que cada print mostra, contexto visível, lacunas |
| 4. Escrever o bloco "claro" de cada item | `hml-report-writer` (1 por lote de itens) | haiku, com revisão do principal | `docs/relatorios/dados/pendencias/claro/<lote>.json` |
| 5. Gerar HTML e PDF | principal | — | `python3 scripts/relatorio-pendencias.py <AAAA-MM-DD>` e `node scripts/gerar-pdf-relatorio.mjs <embutido.html> <saida.pdf>` |
| 6. Revisão | principal | — | confere cada status contra JSON e prints; abre o HTML; amostra 3 itens ponta a ponta |

Dispare as etapas 1, 2, 3 e 4 em paralelo sempre que os itens forem independentes (uma mensagem com várias chamadas de agente). Etapa 3 pode rodar assim que os prints existirem, sem esperar o resto.

## Dados e arquivos

- Entrada: `docs/relatorios/dados/pendencias/G*.json` e `W2*.json` (listas de itens; a onda posterior substitui a anterior). Campos: `id`, `titulo`, `resultado` (`confirmado_defeito|pergunta_po|nao_reproduzido|correto|bloqueado`), `severidade`, `o_que_foi_feito[]`, `observado`, `esperado`, `causa_no_codigo`, `prints[]` ("caminho — legenda"), `dados_criados_no_hml[]`, `o_que_ainda_falta`.
- Bloco claro: `docs/relatorios/dados/pendencias/claro/*.json`, objeto `{ "<id>": { do_que_se_trata, como_reproduzir[], o_que_acontece, o_que_deveria, pergunta } }`. O gerador mescla pelo id. `pergunta` só em item `pergunta_po`.
- Exclusões: itens que só existem por causa do idioma do navegador de teste (ex.: 19 Bolsa Família sem acento, A-S4-10 data mm/dd/yyyy) saem do relatório por `itens.pop(...)` em `carregar()`. O usuário não quer documentar isso (público usa pt-BR).
- Prints: `docs/relatorios/evidencias/pendencias/<chave>/NN-descricao.png`. Retestes: `.../reteste-<item>/` e `dados/pendencias/reteste/<item>.json`.
- O PDF abre todos os blocos recolhidos e fica com ~200 páginas se houver prints grandes; para uma versão enxuta, gere o PDF do HTML de links sem imagens.

## Estrutura de cada item (o que o usuário aprovou)

1. **Do que se trata**: 1–3 frases, para quem nunca abriu o sistema. Explique cada termo (Master, Técnico, Composição familiar, Ingresso, Auditoria). Chamado/CA só no fim, entre parênteses.
2. **Como reproduzir (passo a passo)**: da conta até o resultado. Conta (nome e perfil), ambiente HML, família/pessoa de teste, caminho de menu, nomes exatos dos botões entre aspas, o que digitar, onde olhar. Diga quando um passo grava dado.
3. **O que acontece hoje**: frases simples, mensagens da tela entre aspas.
4. **O que deveria acontecer**: o que o CA/regra pede, ou "Nenhum critério define isso".
5. **Pergunta para o P.O.** (só `pergunta_po`): decisão objetiva com "(A) … (B) …" e o efeito de cada uma; termina dizendo o que está sendo decidido.
6. **Detalhes técnicos** (recolhido): observado, esperado, causa no código, passo a passo do teste. Nunca apague; só recolha.
7. Prints (com contexto, ver abaixo), dados criados no HML.

Estilo: frases curtas; sem sigla sem explicação (CA, RN, HU, CBO, CadÚnico); sem "payload", "endpoint", "DOM", "seletor" no texto principal; nomes e CPFs de teste completos, sem tarja.

## Dados técnicos no relatório

`rico()` em `scripts/relatorio-pendencias.py` formata qualquer texto: chamada de API vira "GET /api/…/<família>/… → resposta 200 (ok)" com o significado do status; JSON vai para um bloco recolhido "ver resposta do servidor" (se cortado no registro, avisa e devolve o resto da frase); `: true/false` vira `: sim/não`; trecho de HTML da tela fica pequeno e cinza. Ao registrar `observado` nos specs, prefira o formato "MÉTODO /caminho → 200 | resposta: {json}" ou "MÉTODO /caminho com 201" para o gerador reconhecer.

## Prints com contexto (obrigatório)

Um print solto não prova nada. Todo print do relatório precisa deixar claro **onde e como** a pessoa estava:

- **Legenda do print** (campo `prints[]` = "caminho — legenda") com: conta e perfil (ex.: "Master E2E Jonas Master"), ambiente (HML), tela/caminho de menu, família ou pessoa aberta, e o que o print prova. Modelo: `Técnico E2E Jonas Tecnico · HML · Família S0 > Resumo · botão "Trocar unidade" visível`.
- **Dentro da imagem**: a faixa do navegador com a URL, ou uma faixa de contexto no topo da imagem. Receita sem mexer na tela do produto: depois do `page.screenshot`, componha com Pillow uma faixa de ~36 px acima (fundo cinza-claro) com `conta (perfil) · HML · URL · hora`. Não injete elemento no DOM do produto.
- **Print de login/entrada**: pelo menos um print por conta mostrando o login feito (nome da conta no canto/menu) e a organização em que está logada.
- Antes de mandar o relatório, o `hml-image-reviewer` confere que cada print tem esse contexto; print sem contexto volta para refazer ou ganha a legenda completa.

## Limites do teste

- "Não tentei" não é resultado aceitável quando dá para tentar. Tente a ação de verdade (pela tela e, se a tela não deixar, pela API com a mesma sessão do perfil) e registre status e corpo da resposta. Exemplo de 04/11: técnico tentou trocar a unidade da família pelo servidor para uma unidade que não é dele; o servidor recusou (422) e a família não mudou.
- Restaure o que mudar (conferindo como Master) e liste a massa. Não altere perfil, papel, permissão ou lotação sem autorização expressa do usuário.
- Antes de documentar defeito: leia o código (front e API) e confira se o remoto mudou (ver SKILL.md). Anote o commit analisado no item (`causa_no_codigo`).
