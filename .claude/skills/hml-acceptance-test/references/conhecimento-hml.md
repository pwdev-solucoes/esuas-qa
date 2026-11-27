# Conhecimento do HML (atualize a cada HU testada)

Última atualização: 26/10/2026 (fumaça do Prontuário S0 a S8: seções "Prontuário (26/10/2026)" no fim do arquivo; correções de CBO 2516-05 e do acesso do técnico). Anterior: 19/10/2026 (HU #11159: 7 de 7; HU #11158: 6 aprovados, 3 parciais, 2 não executados). Fonte: execuções reais no HML.

## Mapa de telas e rotas

| Onde | Rota / caminho | Observações |
|---|---|---|
| Tenant | `/app/cadastros/profissionais-municipais` (menu Cadastros → Profissionais) | **Onde o Master cadastra Profissional** (HU #9357: só o Master). Formulário **em página**, campos sem rótulo ligado (CPF por placeholder `000.000.000-00`; demais por ordem: Nome, Nascimento, Nome da mãe, E-mail, Telefone, Matrícula). Obrigatórios: CPF, nome, nascimento, e-mail, telefone, matrícula **e endereço** ("Adicionar endereço": diálogo com CEP ou Estado→Cidade→bairro→logradouro; escolher a 1ª opção funciona). **Ocupação (CBO) é o que propõe o perfil de acesso**: sem ela o Profissional define a senha mas não entra ("Seu usuario nao esta vinculado a nenhuma organizacao"). Usar "Assistente social". |
| Tenant | `/app/cadastros/profissionais` (rota antiga) | Master leva 403 ao digitar o CPF; Operador sem botão "Novo". Parece resíduo; **não use**. |
| Tenant | `/app/meu-perfil` (avatar → Meu Perfil) | Tem **Alterar senha** (só nova senha + confirmação, mín. 8; não pede a atual), dados pessoais, sessões. |
| Tenant | `/auth/forgot-password` | Tela "Recuperar acesso" pede **e-mail** (não CPF). Link se chama "Esqueceu a senha?". |
| Tenant | `/app/usuarios` | Gestão de Usuários: 403 "Acesso negado" para Master e Operador (HU #11159, CA07). |
| Tenant | `/legal-acceptance`, `/select-tenant` | Todo usuário novo passa pelos termos; quem tem 2+ organizações escolhe a ativa. |
| Admin | `/app/meu-perfil` | Avatar → Meu Perfil → botão **Alterar senha** (diálogo com medidor de força; aceita o e-mail como senha). |
| Admin (Global) | menu USUÁRIOS & PERFIS → **Gestores** (`/app/gestores`) | Cadastro de usuários do Painel Global. Perfis: "Administrador" e "Operador (Admin)" (= ADMIN_OPERADOR, "Operacional Global"). Data de nascimento é **calendário** (botão + selects Mês/Ano + células de dia). |
| Admin | `/app/usuarios-organizacoes` | Usuários de organização (Master etc.): criar, vincular organização/perfil, "Mais ações" → Ver detalhes, Editar, Inativar, **Redefinir senha**, Excluir. |
| Admin | **Redefinir senha** | Só **envia e-mail com link**; o admin não define a senha. A senha atual vale até o usuário concluir. |
| Admin | `/app/tenants` → "Nova Organização" (diálogo) | Campos: Razão social* (máx. 255), Nome fantasia, CNPJ* (numérico ou alfanumérico), Telefone (máscara que **apaga letras/símbolos**), E-mail*, Fuso, Status*. Erros aparecem **no campo**. Mensagens reais: Razão com sinal inválido (`@#$%`, `[ ]`) → "A razão social aceita apenas letras, números, espaços e os sinais - , . / ( ) & '"; Razão só com sinais aceitos (`123`, `---`) → "A razão social precisa conter letras."; Fantasia `---` → "O nome fantasia precisa conter letras."; telefone curto → "O telefone deve ter 10 ou 11 dígitos, com DDD." Organização **não se exclui**. Gerador de CNPJ alfanumérico: `e2e/helpers/cnpj-alfanumerico.ts`. |
| Admin | Gestores → detalhe → Vínculos → "Adicionar vínculo" | Seletor de organização mostra "fantasia · razão · CNPJ" abreviado, nome completo no `title`; achar a org por **trecho único** do nome (o número do carimbo se repete em outras orgs do teste). |
| Admin | Novo Gestor — data de nascimento | Calendário **desabilita dias futuros** e o seletor de Ano começa no ano atual: não dá para informar data futura pela UI. |
| Tenant | `/app/configuracoes` (Organização) | "Dados cadastrais e fiscais — somente leitura para o Master": **sem edição** (HU #11158 CA05 não se aplica). |
| Tenant | Novo Profissional — data de nascimento | `input type=date` com `max` = hoje: o **navegador** bloqueia o envio com mensagem nativa (idioma do navegador; no Chromium do teste sai em inglês "Value must be … or earlier."). Nenhuma chamada à API. |
| Admin | `/app/platform-audits` | Eventos de plataforma (HU #11223). |
| Tenant | `/app/configuracoes` (Minha organização → Configurações) | Abas: Cadastro, Endereço, **Parâmetros TCE/AL** (drawer "Editar parâmetros do TCE/AL"; identificador `#tce-cardug-identifier` com `maxlength=6`; CNPJ da UG localizado pelo placeholder `00.000.000/0000-00`), Responsável e **Histórico** (`?tab=history`, API `tenant-settings/audits`: assunto, "campo: antes → depois", autor, data/hora; Master e Operacional leem). HU #11160. |
| Tenant | `/app/auditoria` | Visão geral da auditoria, só Master (`tenant-audits`); não mostra valores. |
| Tenant | `/app/prestacao-contas/remessas-siap` | Conferência prévia + "Gerar remessa" (API `siap-remittances/pre-check`, `POST siap-remittances`, `/download` zip). Geração é assíncrona. |
| Admin | `/app/tenants/{uuid}` → "Editar informações e contatos" | Onde o Super Admin altera Nome fantasia da organização. |

## Convenções de e-mail/link
- Convite = 2 e-mails: "Bem-vindo(a) ao SigSUAS" e "Defina sua senha de acesso ao SigSUAS". Link de senha: `<painel>/auth/reset-password?token=…`.
- Painel Global = `staging.manager.esuas.pwdev.com.br`; Tenant = `staging.esuas.pwdev.com.br`; API = `staging.api.esuas.pwdev.com.br`.

## Decisões do testador (Jonas) registradas
- **Bloqueio pelo sistema = `passou`** quando o critério é "recusar X" e a interface impede X antes de salvar (ex.: calendário que desabilita data futura, campo `date` com `max`). Registrar o motivo no relatório.
- **Mensagem nativa do navegador** sai no idioma do navegador: o testador confere manualmente em pt-BR (o Chromium do Playwright mostra em inglês); registrar as duas coisas.
- **Espaço em branco abaixo do rodapé** em telas de formulário em página (ex.: Novo Profissional, Tenant) em screenshots de página inteira: reportar como bug visual ao P.O.

## Armadilhas (já custaram tempo)
- **Selecionar item por trecho que se repete** escolhe o item errado (HU #11158 CA07 selecionou a org do CA06 pelo número do carimbo). Use um trecho que só o item testado tem e **confira no print/título qual item foi escolhido**.
- **`passou` por regex frouxo engana** (CA02 passou porque "letras" aparece em "aceita apenas letras…"). Compare a **mensagem exata** com a do CA; se o texto for outro, o status é `parcial` e o texto real vai no relatório.
- **Máscara de campo pode "resolver" o CA sem a mensagem esperada** (telefone: apaga letras). Registrar o que o campo mostra depois de digitar.
- **Validação nativa do navegador** (input date com max) não passa pela API: o teste vê `validationMessage` e nenhum POST; o idioma é do navegador.
- Botão "Alterar logo da organização" casa com `/Alterar/`: filtre por nome ao contar botões de edição.
- **`isVisible({ timeout })` não espera** (já derrubou 3 testes: CBO não escolhida, campo de e-mail, rota de recuperação). Sempre `await expect(x).toBeVisible()` ou `waitFor` antes.
- **Tela de recuperação pede e-mail**, não CPF; nenhum "e-mail não chegou" vale sem conferir o print do formulário.
- **Painel Global limita requisições** ("Too many requests. Please try again shortly.", em inglês): vários testes seguidos derrubam o CA06; esperar alguns minutos e repetir só aquele CA.
- **registra()/grava() devem ler o arquivo e acrescentar**, senão o reinício do worker (após uma falha) apaga os resultados anteriores.
- **Numeração de prints reinicia** quando o spec roda em partes (`--grep`): prints de runs diferentes se sobrescrevem; copie a pasta de evidências para `_anterior-*` antes de repetir um CA.
- Playwright `mask` cobre qualquer texto com dígitos. Não usar.
- **Não chutar rota nem seletor.** Abra o menu real; se não achar, pergunte ao usuário. "Falhou" por rota errada é erro do teste, não do produto.
- **Olhe o print antes de marcar `falhou`/`nao_executado`.** CA05 foi dado como "e-mail não chegou" quando o teste digitava CPF num campo de e-mail.
- `locator.isVisible()` **não espera**; use `waitFor({ state: 'visible' })` antes.
- Heurística de "inglês no e-mail" deve ignorar URLs (a palavra "reset" na URL deu falso "misto").
- Mail.tm: 429 por IP ao criar caixas, Mail.gw: 502. Espere minutos; não repita em laço.
- Sessão do admin cai em poucos minutos; `load` não dispara (usar `waitUntil: 'commit'` + esperar elemento).
- Telas sem `data-testid`; use role/texto.
- Mask em screenshot cobre qualquer texto com dígitos (e-mails, nomes com timestamp): **não usar mask** (ver regra "sem tarjas").

## Utilitário de senhas
`e2e/tests/staging/util-padronizar-senhas.spec.ts` (env `CONTAS_JSON` com o scrape de `/app/usuarios-organizacoes` e `/app/gestores`; `CONTA_FILTRO` para um subconjunto): tenta senhas derivadas do número do nome, troca em Meu Perfil e confere em sessão limpa. Contas "Sem perfil vinculado" (sem organização) não entram no Tenant.

## Contas de teste
- Senha = e-mail da conta; após redefinição `Nova#<e-mail>`. Registro em `e2e/.auth/hml-credenciais.json`.
- Senhas antigas eram derivadas do número do nome (`Senha@E2E#<6 últimos dígitos>`, `Oper@E2E#…`). O utilitário `util-padronizar-senhas.spec.ts` migra contas antigas para o padrão novo (entra, troca em Meu Perfil, confere).
- Usuários também podem ser excluídos no admin ("Mais ações → Excluir"); organização, não.

## Lições da HU #11160 (19/10/2026)
- Campo do identificador tem `maxlength=6`: digitar 7 dígitos corta para 6 sem mensagem; recusa de >6 só se prova pela API (PUT `client/tenant-tce-parameters` → 422). Salvar fica desabilitado com valor inválido; provar a recusa do servidor por API direta.
- Botão de endereço oficial: o card Endereço oficial do Tenant não tem Editar/Adicionar (nem para o Master); org de teste sem endereço → CA de "alterar endereço" fica `nao_executado` e vai ao P.O.
- **Remessa SIAP fica bloqueada pelas unidades "E2E Unidade …" sem endereço/CEP** (massa antiga): para validar o XML (`<Codigo>`), usar uma org nova sem unidades ou completar o endereço dessas unidades.
- Org B para teste de isolamento: Master em `e2e/.auth/hml-credenciais.json` (Org "E2E Org Auditoria 1792152439953"). Troca de `X-Tenant-UUID` pelo Master da B → 403.
- Specs que alteram parâmetros TCE/AL devem restaurar via PUT na API (o valor original pode não passar na validação da tela). Teste-resumo do spec não pode falhar por passo intermediário que será reclassificado.
- Checagem "card tem botão Editar" do spec da trilha é imprecisa; confie no print.

## Reexecução da HU #11160 (20/10/2026)
- Reexecutar um relatório no mesmo dia seguinte é barato: copiar `evidencias/hu<n>-*` e `dados/HU-<n>.json` para `docs/relatorios/_backup-<data>/`, rodar os specs em sequência (haiku), atualizar o JSON in place (data, CNPJs gerados, horários, contagens) e rodar `gerar-relatorio-hml.py`.
- `registra()` acumula passos no `resultado-*.json` entre execuções: usar só os da data de hoje.
- O agente `hml-executor` pode não estar registrado na sessão; usar `general-purpose` com `model: haiku` e o mesmo prompt.
- No `hu11160-trilha.spec.ts`, `SEM_ENDERECO` é registrado como `nao_executado` (CA11b), não `falhou`; o resumo do spec ainda calcula "parcial" para o CA11b, mas o status correto é `nao_executado`.
- O `globalSetup` avisa que `docker-compose.qa.yml` não existe (cache:clear); é só aviso.

## Lições da HU #11131 (22/10/2026, spec `hu11131-vinculo-funcao.spec.ts`)
- **Placeholder do campo "Função nesta unidade (CBO)" vazio depende da entrada**: "Selecione a função" no drawer do Visualizar do Profissional; "Selecione o CBO" no modal Vincular profissional (unidade → Profissionais). Não use um texto só para as duas.
- **Visualizar do Profissional não mostra a ocupação (CBO) do cadastro quando o profissional não tem perfis sugeridos** (ex.: 1422-05): a ocupação só aparece em "Editar cadastro". Quando há sugestões, aparece o bloco "Acesso a confirmar: A ocupação NNNN-NN prevê estes acessos…" (só o código, sem o nome). Para conferir a ocupação gravada, leia no formulário "Editar cadastro" e saia sem salvar.
- Entrada pela unidade: o modal "Vincular profissional" lista profissionais de qualquer ocupação; o profissional sem CBO deixa a função com o placeholder vazio (CA02/CA03 conferidos).
- Massa de seed pode trazer vínculo antigo com outra função (o profissional AS tinha vínculo com 1422-05 na "E2E Unidade CA01" antes da execução): conferir o estado inicial no print antes de concluir.
- Aviso CA05/CA06 (texto fixo, HML): "Ocupação no cadastro" × "Função neste vínculo", com "São informações independentes. O aviso não impede o salvamento."; "Salvar" fecha o drawer sem diálogo de confirmação.
- Troca de ocupação 2516-05 → 2515-30 pede o diálogo "Alterar a ocupação do profissional?" (botão "Confirmar e salvar"); o vínculo existente mantém 2516-05 e o novo vem 2515-30.
- **Edição da ocupação (CA09–CA14)**: apagar a ocupação abre "Remover a ocupação do profissional?" ("A ocupação será removida. O acesso do profissional não será alterado. Para alterar permissões, use o Visualizar do Profissional."); informar ocupação em quem está sem abre "Informar a ocupação do profissional?" ("As permissões do profissional serão ajustadas à nova ocupação. Alterações de permissão são feitas no Visualizar do Profissional."). A trilha do profissional registra a retirada como "Cbo removed" (inglês) com autor e data; editar só o telefone não gera linha de alteração (só "Consulta à auditoria").
- **Mapa CBO no HML** (22/10): 2516-05 sugeria "Visualização de Detalhes da Família — LGPD"; 4221-05 sugeria "Apoio Administrativo". **Corrigido em 26/10** (Prontuário S0): 2516-05 sugere também Operador e "Técnico de Referência (PAIF / PAEFI)", que ficaram gravados no cadastro do técnico de teste; o LGPD fica em "Acesso a confirmar". O CA10 da #11131 cita só o Técnico de Referência. 4221-05 sugere Operador e Apoio Administrativo, sem LGPD. Confira o mapa real antes de montar a pré-condição de um CA.
- Cadastro de Profissional **sem ocupação salva** (HTTP 201, "Nenhum perfil de acesso vinculado"), ao contrário do que se supunha; o texto da seção "Acesso do profissional" traz a orientação do Visualizar, sem atalho.
- Profissionais de teste não têm exclusão pela UI: liste a massa no relatório.

## Lições do Prontuário S3 — Diagnóstico (26/10/2026, spec `prontuario-s3-diagnostico.spec.ts`)
- **Série com registro existente:** o botão "Registrar" só aparece com a série vazia. Com registro, o cartão mostra **"Alterar"**, que abre "O que você quer fazer?": "A situação da família mudou (registrar atualização)" (novo registro) ou "Houve erro no registro (corrigir)" (edita o mesmo registro). Specs de série precisam dessa escolha.
- **Dados da série carregam tarde:** logo após trocar de aba o painel pode estar vazio; esperar o cartão ou o texto antes de ler.
- **`fullPage` não captura o conteúdo rolado do drawer/painel**: o print corta o cartão e o botão. Usar `element.screenshot()` do painel ou rolar o drawer.
- **Unidade no drawer "Registrar atualização"** não é `combobox` com nome "Unidade" (não achado por role); conferir o DOM antes de escrever seletor.
- **Radio do drawer** (ex.: "Domicílio em área de risco"): o input fica fora da viewport; `check({force:true})` falha. Clicar no rótulo visível.
- **Barra de abas do Prontuário rola na horizontal** (scrollWidth > clientWidth): contar abas sem rolar dá número errado. O técnico vê 18 `role=tab`; "Educação", "Trabalho e rendimentos" e "Saúde" são botões, não abas.
- **Acesso restrito ao prontuário** ("Você não possui a permissão 'Visualização de Detalhes da Família — LGPD'"): **não se confirmou para o técnico de 2516-05.** Esta linha dizia que aparecia para ele em reexecução de 26/10. Corrigido: o diagnóstico de 26/10 (12:08 a 12:15) abriu o prontuário do técnico normalmente, e a frase só foi vista para o Operador sem LGPD (S1, 10:50). A causa do episódio do S3 não foi determinada (Diário do Prontuário, incidente 1). Antes de concluir "sem acesso", confira o Visualizar do profissional e o print.
- **Serial mode:** um teste que falha faz os seguintes ficarem "did not run". Para leitura independente, rodar com `-g` depois.

## Prontuário (26/10/2026): mapa de telas e quem acessa

Fonte: `docs/relatorios/dados/PRONT-DIARIO.md` e `PRONT-S0-notas.md`. Só entram rotas vistas no HML; o resto é nome de menu ou aba.

| Tela | Caminho / rota | Quem acessa (observado) |
|---|---|---|
| Pesquisa de Pessoas | menu "Famílias" → `/app/cadastros/pesquisa-pessoas` | Todos os perfis. O menu "Famílias" leva à pesquisa, não a uma lista de famílias. Sem LGPD, "Visualizar Família" fica desabilitado |
| Prontuário (Visualizar Família) | botão "Visualizar Família" na pesquisa → `/app/cadastros/familias/<uuid>`; abas por `?tab=` | Master e técnico com LGPD: 18 abas. Não técnico sem LGPD: "Acesso restrito", 0 abas |
| Nova Família | menu "Nova Família" → `/app/cadastros/familias/nova` | Master criou as famílias de teste das massas S0 e S6 |
| "Vincular a família" | botão na pesquisa, para quem não tem vínculo com a família | Técnico do CREAS diante da família de referência CRAS (S5, S7) |
| Profissionais | `/app/cadastros/profissionais-municipais` (detalhe "Visualizar") | Master |
| Unidades Socioassistenciais | `/app/unidades` (detalhe via "⋯" → "Ver detalhes") | Master |
| Apuração de Atendimentos | menu (rota não confirmada) | Master. Técnico com LGPD recebe 403 (ver achados) |
| Apuração de Capacitação | menu | Master (9 unidades). Técnico vê só a linha do CRAS dele |
| Remessas SIAP | `/app/prestacao-contas/remessas-siap`, pelo menu | Master e técnico. Por URL direta dá 403 para ambos |
| Mapa do CREAS | menu | Master. Não técnico: 403 "Acesso negado" |
| Encaminhamentos pendentes | aba/menu de encaminhamentos | CREAS. Com a lista vazia diz que já têm desfecho (pergunta 13 do Diário) |
| Acompanhamento | aba do prontuário; cartões na Apuração | Técnico e Master. Técnico do CRAS sem item de menu da apuração |
| Anotações | aba "Anotações", botão "Registrar anotação" | Técnico grava; Master lê; não técnico sem LGPD não entra |
| Auditoria | `/app/auditoria` (visão geral) e trilha da família | Master. A trilha tem textos em inglês |
| Famílias sem unidade | não apareceu nas fontes | Não mapeado |

## Prontuário (26/10/2026): regras de acesso observadas

- **LGPD:** "Visualizar Família" exige o perfil "Visualização de Detalhes da Família — LGPD" na organização. Sem ele, o botão fica desabilitado na pesquisa e a rota direta mostra "Acesso restrito".
- **"Acesso a confirmar":** a ocupação 2516-05 sugere o LGPD, mas ele não vem sozinho. O Master marca o checkbox LGPD e clica "Confirmar acesso" no Visualizar do profissional. O botão só habilita com o checkbox marcado. Depois aparece "Acesso confirmado com sucesso.", o perfil entra na lista e o bloco some.
- **Técnico × não técnico:** o técnico (2516-05, com LGPD) abre o prontuário com 18 abas. O não técnico (4221-05, Operador + Apoio Administrativo, sem LGPD) não abre, e a ocupação dele não sugere LGPD. Liberar o LGPD para ele depende de decisão do usuário.
- **Lotação:** o acesso à família depende de lotação vigente na unidade. O técnico do CREAS, lotado no CREAS, não vê a família de referência do CRAS e a pesquisa oferece "Vincular a família". A negativa diz "encaminhada a unidades onde você não possui lotação vigente" mesmo com lotação (A-S6-5 do Diário).
- **CREAS perde acesso após desfecho:** encaminhamento CRAS → CREAS com desfecho "Atendido" e sem PAEFI fez o CREAS perder o acesso à família (print 37 do S5). O CA fala em "quem assumiu continua", então a regra está com o P.O. (pergunta 12 do Diário; #10888 CA05).
- **Anotações:** o toast diz "lido apenas pela equipe técnica e pelo gestor Master" e o aviso diz "todas as unidades com acesso ao prontuário". Os dois textos se contradizem (pergunta 71).

## Prontuário (26/10/2026): armadilhas de automação

Os itens já descritos no bloco do S3 (Alterar → "O que você quer fazer?", `fullPage` cortando, `element.screenshot` para drawers, 18 `role=tab`, serial mode) valem aqui também e não são repetidos.

- **Drawer não fecha após salvar:** no integrante (S3) o drawer continua aberto com o valor gravado e o botão "Salvar condições" desabilitado. Enquanto estiver aberto, ele bloqueia as abas seguintes (S3, R3-2). Feche com "Fechar" antes do passo seguinte. No cancelamento de atendimento (S4) o print saiu depois de fechar o diálogo.
- **Máscara de centavos:** renda digitada como "1500" gravou R$ 15,00. Confira o valor formatado no campo antes de salvar.
- **Verificação por texto passa sem o dado:** a trilha da troca de unidade do S2 passou sem nenhuma troca (o print mostra só a criação da família). "Pessoas oferecidas" passou vazia (S4). O contador do cartão foi lido pelo texto e pegou o cartão errado (S6). Confira o print e exija o evento específico com tipo e antes/depois. Não use regex que aceita qualquer palavra.
- **Trace ENOENT:** copiar o trace ao fechar o contexto falha com `ENOENT` em `test-results/.playwright-artifacts-0` (S0-acesso, S2, S3). Rode com `--trace off`. Os passos já registrados continuam valendo.
- **Login com rate limit:** "Muitas requisições" no login do HML (S1, S4, S8) e login que passa de 90 s (S5, S7). Os specs não têm retry. Espere alguns minutos e rode só o cenário afetado.
- **JSON acumulado:** os `resultado-*.json` do Prontuário guardam todas as rodadas (S4 tem 135 entradas; S7 tem 147). Vale o último registro de cada passo. Passos renomeados deixam a entrada `falhou` antiga (S4-I7, S8-I8).
- **Print com drawer fechado:** o print tirado depois de fechar o diálogo não mostra o aviso nem a recusa (S1 print 17; S4 cancelamento). Tire o print antes de fechar.

## Prontuário (26/10/2026): processo, massa e LGPD

- **Cenário que grava roda UMA vez.** No S3, retries sem conferir o estado criaram 65 registros de teste na família S0, e a rodada 3 acrescentou 25: são 90. Falhou: corrija o spec antes de repetir. Só cenário de leitura pode ser repetido à vontade.
- **Sem exclusão pela UI:** diagnósticos, condições, anotações, encaminhamentos e participações não se apagam. Atendimento se cancela (status "Cancelado"), não se exclui. A limpeza é pelo banco (pergunta 39 do Diário). Liste a massa no relatório.
- **Contas E2E:** só contas criadas pela operação, com prefixo `E2E`. Nenhuma conta de pessoa real. Senha e credencial ficam fora do relatório.
- **Quem recebeu LGPD (26/10, por autorização expressa do usuário):** o técnico de teste da S0, o `E2E Jonas Tecnico` e o técnico do CREAS do S5. Nenhum outro perfil, papel, permissão ou mapa CBO foi alterado. O não técnico de teste segue sem LGPD, e a decisão está pendente (ela destravaria os CAs de sigilo do não técnico nos S1, S7 e S8).

## Prontuário (26/10/2026): perfis e CBO

- **2516-05 (Assistente social):** sugere Operador (posto base), Técnico de Referência (PAIF / PAEFI) e o LGPD em "Acesso a confirmar". Ao salvar o profissional, os dois perfis são gravados; o LGPD só entra depois da confirmação do Master.
- **4221-05 (apoio):** sugere Operador e Apoio Administrativo, sem LGPD.
- **Regra em aberto:** o CA10 da #11131 cita só o Técnico de Referência para 2516-05, e o mapa real traz também Operador e LGPD. Confirme com o P.O. antes de montar a pré-condição (pergunta 9 do Diário).
- **Nome do perfil:** não existe "Operacional" na lista; o perfil é "Operador".

## Prontuário (26/10/2026): achados de produto recorrentes

- **Textos em inglês:** "Close" nos drawers de planejamento e evolução (S6); a trilha de auditoria mostra "Person global access", "Cbo suggestion confirmed", "Roles granted from suggestion", "Family member work condition", "Cbo removed" (pergunta 40); o aviso de troca de unidade diz "The E2E CRAS … team will no longer see this family record" (pergunta 18); "Dashboard" no 403 de Remessas SIAP (A-S8-7).
- **"Bolsa Familia" sem acento** na tela; a HU e o CA usam "Bolsa Família" (pergunta 19).
- **403 do técnico na Apuração de Atendimentos:** "Seu perfil de acesso nesta organização não inclui a tela Apuração de Atendimentos." O mesmo técnico vê a Apuração de Capacitação. Contradiz #10711 CA08 e #10844 CA15 (perguntas 29 e 44).
- **Data futura:** a recusa da data está certa, mas aparece também "Não foi possível carregar as opções do formulário" e as unidades somem do formulário (A-S4-2).
- **Identificadores técnicos na tela SIAP:** "Campo: EnderecoUnidadeSocial" e "CARDUG" (A-S8-6).
- **Acolhimento para o Master:** "Registrar acolhimento" aparece para o Master, e o guia diz que ele só lê (pergunta 7 e 62).

## Pendências do Prontuário (03–04/11/2026): lições

- **Repos desatualizados:** em 04/11 `repos/api` estava 87 commits atrás de `origin/develop` e `repos/client` 53 (Sprint 26, HUs #11399 a #11408). Sempre `git fetch` antes de ler código (ver SKILL.md). A atividade coletiva foi refeita na US-AJ-07 (#11404); `RegistrarAtividadeColetivaPage.vue` foi removida do remoto.
- **Atividade coletiva (versão antiga, 24/10):** campo único "Nome, CPF ou código familiar" ligado só a `criteria.name`; tudo ia como `filter[name]` para `GET /api/client/person-search`. A API tem filtros `cpf` e `family_code` (igualdade exata) e `name` (nome civil ou social; no remoto, também apelido). Família S0 não tem código familiar (fora do CadÚnico).
- **Drawer "Incluir integrante" (Composição):** `AddMemberDrawer.vue` usa `can-link=false` de propósito; o vínculo de pessoa de outro município é do balcão (#10660). Pessoa cadastrada **dentro** do drawer volta selecionada; "Incluir na composição" só habilita com **parentesco** escolhido. Fechar o drawer e pesquisar o mesmo CPF cai em "Esta pessoa já está cadastrada na plataforma", sem botão de vincular (pergunta ao P.O. S2-N23).
- **Assinatura da anotação:** `FamilyNoteFormSheet.vue` mostra "Função não informada" enquanto nenhuma unidade está escolhida; com unidade, `function.name ?? role_label`. A API (`GET /api/client/families/{uuid}/notes/options`) manda `role_label: "Gestão municipal"` para o Master sem lotação. Leia a linha **depois** de escolher a unidade.
- **Trocar unidade:** `PUT /api/client/families/{uuid}/reference-unit` com `{"social_unit_id": <id inteiro>, "confirmed": true}` (não `social_unit_uuid`). Técnico só troca para unidade onde tem lotação vigente: senão 422 "Você só pode referenciar famílias em unidades onde possui lotação vigente.", antes mesmo de olhar `confirmed`. Na tela, a lista "Para" do técnico lotado em uma unidade só traz a atual com `aria-disabled="true"` (clique estoura timeout; não é bug do teste). Ids: E2E CRAS Prontuario S0 = 58; E2E CRAS Rural Pend = 61.
- **Salvar condições (Composição > Condições):** o diálogo "O que você quer fazer?" tem "A situação da família mudou" (abre tela de conferência com "Voltar" e "Registrar atualização") e "Houve erro no registro" (corrige e grava na hora, "Correção registrada."). Corrigir registro antigo grava e não se desfaz pela tela.
- **Itens só de idioma:** com o navegador do teste em inglês aparecem "Bolsa Familia" sem acento e data mm/dd/yyyy. Não documentar (público em pt-BR); rode o teste com `locale: 'pt-BR'`.
- **Auditoria da organização** (menu CONFIGURAÇÕES): mostra nomes de campo em inglês ("Intake form", "Referring agency name"); correção de ingresso aparece como "Registro atualizado" sem valor antes/depois.

## Rodada 3 (04/11/2026): lições
- **HML já está na Sprint 26** (atividade coletiva nova, #11404): menu "Atividades Coletivas" > "Registrar atividade coletiva", campos **"Nome" e "CPF"** separados (sem código familiar), "Dados da atividade" (data, Unidade, Tipo de atendimento, Responsável técnico, Descrição) e botão "Registrar atividade". Busca por CPF (com máscara ou só dígitos) acha a família: `GET /api/client/person-search?filter[cpf]=<11 dígitos>`. O nome vai em `filter[name]`; se o campo CPF ficar preenchido, a chamada leva os dois.
- **Condições do integrante (Composição > "Condições"):** "Registrar atualização" **não envia nada** enquanto o campo **"Selecione a unidade"** do registro estiver vazio (ele abre vazio em toda abertura; a mensagem "Selecione a unidade do registro." fica rolada para baixo). Com a unidade escolhida: `PUT /api/client/families/{uuid}/members/{uuid}/conditions` → 200 "Condições do integrante salvas." O aviso "Faltam informações exigidas pelo leiaute 15.10" lista Renda, Alfabetizado, Escolaridade e Doença grave mas **não** era o que bloqueava. A 1ª gravação de um integrante não mostra o diálogo "O que você quer fazer?" (só aparece quando já há registro). O Histórico (aba Trabalho e rendimentos) mostra uma coluna datada por gravação, mais recente à esquerda, com autor e unidade.
- **Teste que "não grava" e não mostra erro:** antes de culpar a sessão ou o produto, procure campo obrigatório vazio fora da área visível do drawer (role até o fim) e confira se alguma requisição não-GET saiu.
- **Famílias de teste sem código familiar:** nenhuma das 12 famílias "E2E" achadas na Pesquisa de Pessoas tem código (todas "fora do CadÚnico"). Para testar código familiar é preciso importar família do CadÚnico (Importações > Cadastro Único).
- **Desvincular integrante:** na família atual, "Desvincular" pede data e motivo (`DELETE` → 200) e a pessoa vai para o histórico de desvinculados. O drawer "Incluir integrante" de outra família mostra "Incluir na composição" habilitado e só depois do clique responde 409 `person_already_linked_in_tenant` ("A pessoa já integra outra família", botões "Fechar" e "Abrir a família atual", sem desvincular). Depois do desvínculo, o drawer cai em "já cadastrada na plataforma"; "Vincular a família" (Pesquisa de Pessoas) pede o **Código Familiar** da família de destino (família sem código não serve).
- **Log de teste:** nunca grave corpo de login (`POST /auth/login`) nos JSON de passos; mascare só credenciais. Os specs `rodada3-loteA.spec.ts` antigos ainda registram o corpo do login.

## Rodada de 12/11/2026 (HUs #11543–#11555, 12 agentes haiku em paralelo)
Relatórios em `docs/relatorios/2026-11-12/` (um HTML por HU, + `dados/HU-<n>-aprendizados.md` com o detalhe de cada agente).

### Armadilhas novas (já custaram rodadas)
- **`passo()`/helpers que engolem exceção** fazem o Playwright marcar "passed" com passos falhos (HU #11554, CA02/CA03). O helper deve relançar a exceção e as restaurações ficam em `try/finally`. Nunca confie no "passed": leia `resultado-*.json` e os prints.
- **Spec em modo serial** para na primeira falha e os CAs seguintes nunca rodam. Use testes independentes e rode CA por CA com `-g`.
- **Limite de login do HML ("Muitas requisições", 429)**: com vários agentes, cada login pode esperar 10–15 min. Reaproveite sessão salva, 30–45 s entre contas, retentativa com espera crescente.
- **Massa compartilhada entre agentes contamina CAs**: encaminhamentos criados por uma HU fizeram o CREAS ver a família S0 (#11548 CA05 falso "falhou") e mudaram a lista de pendentes (#11552 CA05). Crie família própria por HU (prefixo `E2E <n>`); não troque a unidade de referência de famílias de outras HUs (S6 foi trocada e restaurada pela #11549). Um agente só por HU: a cobrança errada ao agente errado fez dois agentes sobrescreverem spec/plano da #11546.
- **Leitura de drawer**: ler `innerText` logo após abrir pega só o cabeçalho ("Valores alterados não são exibidos") e vira falso defeito; espere o conteúdo e confirme pelo print (#11554 CA03: o detalhe mostra "Demanda espontânea → Encaminhamento da Saúde").
- **Sub-abas do prontuário**: topo = Família, Diagnóstico, Atendimento e acompanhamento, Proteção Social Especial. "Ingresso e programas" e "Atendimentos" ficam em Atendimento e acompanhamento; "Condições habitacionais" e "Trabalho e rendimentos" em Diagnóstico; "Violência", "Medidas socioeducativas", "Acolhimento" em Proteção Social Especial; "Composição Familiar" é botão com contador no nome (casar pelo início do texto).
- **Auditoria (`/app/auditoria`)** é paginada: a linha pode não estar na 1ª página; volte ao início antes de procurar.
- **Bolsa Família** vem do CadÚnico (`pbf.source=cadunico`, não editável): CAs que exigem família com BF ficam `nao_executado` sem importação.
- **Editor do modelo de relatório não exibe os códigos de encaminhamento já salvos** (caixa do código 14 aparece desmarcada); prove a ligação com um código de controle (código 15 não altera B.6).
- **Catálogo e CA**: gás/água-energia/passagem não existem como tipo de benefício eventual no HML (#11545 CA03).
- Algumas HUs não estão no MCP (#11543–#11555 ausentes do inventário): usar vizinhas (#11289, #11292, #11294, #11295, #10709, #11177).
- Código remoto já traz a Sprint 27 (api 8eee7ef, client 520e672 de 11/11/2026); o local está 223/145 commits atrás. Leia com `git show @{u}:<arquivo>`.

### Rotas/telas novas
- RMA do CREAS: `/app/protecao-especial/rma-creas` (Blocos I–IV, apuração com data/hora, K/L/B.5 digitados com selo "Informado pela equipe", PDF, aviso de pendência com "Imprimir mesmo assim").
- Relatório de Atividades (HU #11545/#11546): modelo em Configurações > Modelos (Master); relatório por unidade/mês; B.6 só calculado; digitadas com campo e autoria.
- Troca de unidade, Incluir integrante (confirmação de identidade no painel), Pesquisa de Pessoas: ver HU #11549.

### Contas/massa criadas nesta rodada (HML)
E2E 11552 Psicologo e E2E 11552 Auxiliar (CPF 53888130450, LGPD concedido), E2E 11553 Tecnico2 (2 lotações), famílias E2E RMA (10), E2E 11550, E2E 11555, org isolada E2E Org Remessa Isolada (unidade HU11545). Credenciais em `e2e/.auth/hml-credenciais.json` e `hu<n>-massa.json`. Não há exclusão pela UI; limpeza só pelo banco.
- **Desligamento de acompanhamento (HU #11551, RN06/RN08):** a API recusa técnico de outra unidade com 403 `discharge_unit_not_conducting` (nada gravado); sem vínculo com a família a recusa vem como `block_restricted`. Técnico da própria unidade: 201. A evolução do atendimento/atividade coletiva é obrigatória para família acompanhada na unidade ("Registre a evolução: esta família está em acompanhamento nesta unidade."); placeholder sem "(opcional)".

## Lições da HU #11543 (16/11/2026)
- **Bolsa Família** só entra por importação do CadÚnico (menu IMPORTAÇÕES → Cadastro Único): validate → store → sync. Exige endereço oficial da org com município (PUT client/official-address). O CSV deve trazer todos os membros ativos de cada família, senão o sync os desvincula. Receita e chamadas: `docs/relatorios/2026-11-16/dados/cadunico-import-resultado.md`.
- **Segundo município**: o município vem do endereço da unidade (não há campo na org). Criar org B no Painel Global + Master B + unidade CREAS (Arapiraca/AL) + técnico. Técnico novo só abre o RMA após "Confirmar acesso" do perfil sugerido pela ocupação. Unidade fora do escopo: API 422; tenant alheio: 403. Receita: `municipio-b-ca11-resultado.md`.
- Relatório entregue só o HTML completo (sem `_links`) quando o usuário pedir; o gerador cria os dois, apague o `_links`.
