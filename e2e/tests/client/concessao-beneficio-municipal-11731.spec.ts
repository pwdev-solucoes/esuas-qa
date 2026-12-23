import fs from "node:fs";
import path from "node:path";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11731 — solicitação, desfecho e concessão de benefício municipal (aba "Benefícios" do prontuário). Spec MANUAL
 * no project `chromium-tenant`, CA01–CA12 e CA14. Dois logins: o Master (`E2E_CLIENT_MASTER_*`) solicita, renova,
 * encerra e consulta; desde a HU #11874 conceder/não conceder é só da assistente social lotada (Master sem exceção),
 * então o desfecho é feito por Ana (`E2E_CLIENT_SOCIAL_WORKER_*`, lotada também na unidade da massa pelo
 * `E2EBenefitRequirement11877Seeder`) com o parecer social. Massa: `E2EBenefitGrants11731Seeder` (reaplicar antes de
 * cada rodada; datas relativas a hoje). Nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava os prints em
 * `e2e/reports/11731-solicitacao-concessao-beneficio-municipal-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8000";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(
  __dirname,
  "../../../../e2e/reports/11731-solicitacao-concessao-beneficio-municipal-acceptance/screenshots",
);
const id = (n: number) => `00000000-0000-4000-8000-000011731${String(n).padStart(3, "0")}`;
const UNIT = id(90);
const UNIT_NAME = "E2E CRAS Benefícios 11731";
const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });
test.describe.configure({ mode: "serial" });

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

function today(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
function addMonthsNoOverflow(d: Date, n: number): Date {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
}
function monthStart(k: number): Date {
  const t = today();
  return new Date(t.getFullYear(), t.getMonth() - k, 1);
}
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const br = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
const expectedEnd = (start: Date, months: number) => addDays(addMonthsNoOverflow(start, months), -1);

const OPINION = "Parecer social fictício da regressão E2E da HU #11731.";

/** Página da vez: os helpers usam `page`; `master` e `social` (assistente social) são as duas sessões. */
let page: Page;
let master: Page;
let social: Page;
async function as(p: Page): Promise<void> {
  page = p;
  await p.bringToFront();
}

async function shot(name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

const tid = (testId: string): Locator => page.locator(`[data-testid="${testId}"]:visible`);

async function openBenefits(family: number): Promise<void> {
  await page.goto(`/app/cadastros/familias/${id(family)}?tab=beneficios`);
  await dismissPlatformUpdates(page);
  await expect(tid("benefit-request-register-action").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700);
}

async function choose(trigger: Locator, option: string | RegExp): Promise<void> {
  await trigger.click();
  await page.getByRole("option", { name: option }).first().click();
}

/** Abre o formulário, preenche data, unidade e benefício. Não envia. */
async function fillRequest(date: Date, benefit?: string): Promise<void> {
  const initial = page.waitForResponse((r) => r.url().includes("/benefit-requests/options"));
  await tid("benefit-request-register-action").first().click();
  const sheet = tid("benefit-request-form-sheet");
  await expect(sheet).toBeVisible();
  // As opções do dia de hoje carregam ao abrir (duas chamadas); espera para que não sobrescrevam as da data informada.
  await initial;
  await page.waitForTimeout(1_500);
  if (iso(date) !== iso(today())) {
    const options = page.waitForResponse(
      (r) => r.url().includes("/benefit-requests/options") && r.url().includes(`requested_on=${iso(date)}`),
    );
    await tid("benefit-request-form-date").fill(iso(date));
    await options;
  }
  await page.waitForTimeout(700);
  if (await tid("benefit-request-form-unit").count()) await choose(tid("benefit-request-form-unit"), UNIT_NAME);
  await page.waitForTimeout(700);
  if (benefit) await choose(tid("benefit-request-form-benefit"), new RegExp(benefit));
}

async function submitRequest(): Promise<string> {
  const response = page.waitForResponse(
    (r) => /\/benefit-requests$/.test(r.url()) && r.request().method() === "POST",
  );
  await tid("benefit-request-form-submit").click();
  const res = await response;
  expect(res.status()).toBe(201);
  await page.waitForTimeout(700);
  return ((await res.json()) as { data: { uuid: string } }).data.uuid;
}

async function action(kind: string, uuid: string, confirm: string, pathPart: string): Promise<void> {
  const response = page.waitForResponse((r) => r.url().includes(`/${uuid}/${pathPart}`) && r.request().method() === "POST");
  await tid(confirm).click();
  expect((await response).status()).toBeLessThan(300);
  await page.waitForTimeout(700);
  void kind;
}

/** Conceder (assistente social, #11874): preenche o parecer social obrigatório e confirma. */
async function grant(uuid: string): Promise<void> {
  if (!(await tid("benefit-grant-sheet").isVisible())) await tid(`benefit-request-action-grant-${uuid}`).click();
  await expect(tid("benefit-grant-sheet")).toBeVisible();
  await tid("benefit-grant-opinion").fill(OPINION);
  await action("grant", uuid, "benefit-grant-submit", "grant");
}

/** #11874 — o Master não tem exceção: sem "Conceder"/"Não conceder" no cartão. */
async function expectNoOutcomeActions(uuid: string): Promise<void> {
  await expect(tid(`benefit-request-action-grant-${uuid}`)).toHaveCount(0);
  await expect(tid(`benefit-request-action-deny-${uuid}`)).toHaveCount(0);
}

/** #11729 — chamada direta à API do client (mesma sessão do Master), para provar a recusa no servidor. */
async function api(method: "GET" | "POST" | "PUT" | "DELETE", url: string, data?: unknown) {
  const cookies = await page.context().cookies();
  const xsrf = decodeURIComponent(cookies.find((c) => c.name === "XSRF-TOKEN")?.value ?? "");
  return page.context().request.fetch(`${API_BASE}/api/client${url}`, {
    method,
    data,
    headers: {
      Accept: "application/json",
      Origin: BASE!,
      Referer: `${BASE}/app`,
      "X-Requested-With": "XMLHttpRequest",
      "X-Tenant-UUID": TENANT_UUID,
      "X-XSRF-TOKEN": xsrf,
    },
  });
}

/** Abre o calendário do campo `label` dentro de `scope` e escolhe o dia ISO (molde de gerir-beneficios-municipais-11729). */
async function pickDate(scope: Locator, label: string, day: string): Promise<void> {
  await scope.locator(`div:has(> label:has-text("${label}")) > button`).first().click();
  const cell = page.locator(`[data-reka-calendar-cell-trigger][data-value="${day}"]:not([data-outside-view])`);
  for (let i = 0; i < 24 && !(await cell.isVisible()); i++) {
    await page.locator(`[data-slot="calendar"] > div:first-child button:nth-of-type(1)`).click();
  }
  await cell.click();
}

async function login(browser: Browser, cpfVar: string, pwdVar: string): Promise<Page> {
  const p = await browser.newPage({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
  await p.goto("/auth/login");
  await loginAsTenantUser(p, credential(cpfVar), credential(pwdVar), { tenantUuid: TENANT_UUID });
  await dismissPlatformUpdates(p);
  return p;
}

test.beforeAll(async ({ browser }) => {
  master = await login(browser, "E2E_CLIENT_MASTER_CPF", "E2E_CLIENT_MASTER_PASSWORD");
  social = await login(browser, "E2E_CLIENT_SOCIAL_WORKER_CPF", "E2E_CLIENT_SOCIAL_WORKER_PASSWORD");
});

test.beforeEach(async () => {
  await as(master);
});

test.afterAll(async () => {
  await master?.close();
  await social?.close();
});

test.describe("HU #11731 — solicitação, desfecho e concessão de benefício municipal (Master + assistente social)", () => {
  test("CA14 — sem competência na data: o benefício não é oferecido e a tela diz a data", async () => {
    await openBenefits(5);
    const date = addDays(monthStart(2), 14);
    await fillRequest(date);
    await expect(tid("benefit-request-form-unavailable")).toContainText(
      `Auxílio-natalidade E2E 11731: O benefício não tem competência vigente em ${br(date)}.`,
      { timeout: 15_000 },
    );
    await tid("benefit-request-form-unavailable").scrollIntoViewIfNeeded();
    await shot("CA14-sem-competencia"); // a tela diz a data (antes de abrir a lista, que cobre o aviso)
    await tid("benefit-request-form-benefit").click();
    const option = page.getByRole("option", { name: /Auxílio-natalidade E2E 11731/ });
    await expect(option).toBeVisible();
    await expect(option).toHaveAttribute("data-disabled");
    await expect(page.getByText(`O benefício não tem competência vigente em ${br(date)}.`).first()).toBeVisible();
    await shot("CA14-opcao-indisponivel");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  });

  test("CA01 — solicitar com prazo e conceder com período (valor e fim previsto da competência)", async () => {
    await openBenefits(5);
    const requested = addDays(today(), -2);
    await fillRequest(requested, "Auxílio-moradia E2E 11731");
    await expect(tid("benefit-request-form-summary")).toContainText("15 dia(s)");
    const uuid = await submitRequest();
    await expect(tid(`benefit-request-status-${uuid}`)).toHaveText(/Em análise/);
    await expect(tid(`benefit-request-deadline-${uuid}`)).toContainText(br(addDays(requested, 15)));
    await shot("CA01-solicitacao-prazo");
    await expectNoOutcomeActions(uuid);

    await as(social);
    await openBenefits(5);
    await tid(`benefit-request-action-grant-${uuid}`).click();
    await expect(tid("benefit-grant-amount-fixed")).toContainText("600,00");
    await tid("benefit-grant-opinion").fill(OPINION);
    await shot("CA01-concessao-formulario");
    await grant(uuid);
    await expect(tid(`benefit-request-status-${uuid}`)).toHaveText(/Concedida/);
    await expect(tid(`benefit-request-amount-${uuid}`)).toContainText("600,00");
    await expect(tid(`benefit-request-starts-on-${uuid}`)).toContainText(br(today()));
    await expect(tid(`benefit-request-expected-end-${uuid}`)).toContainText(br(expectedEnd(today(), 6)));
    await shot("CA01-concessao-periodo");
  });

  test("CA02 — renovar dentro do limite: o fim previsto avança 6 meses e a renovação vai ao histórico", async () => {
    await openBenefits(1);
    const uuid = id(102);
    const granted = addDays(today(), -20);
    const previous = expectedEnd(granted, 6);
    const next = addDays(addMonthsNoOverflow(addDays(previous, 1), 6), -1);
    await expect(tid(`benefit-request-expected-end-${uuid}`)).toContainText(br(previous));
    await tid(`benefit-request-action-renew-${uuid}`).click();
    await expect(tid("benefit-renew-dialog")).toBeVisible();
    await expect(tid("benefit-renew-current-end")).toContainText(br(previous));
    await action("renew", uuid, "benefit-renew-confirm", "renewals");
    await expect(tid(`benefit-request-expected-end-${uuid}`)).toContainText(br(next));
    await tid(`benefit-request-expand-${uuid}`).click();
    await expect(tid(`benefit-request-details-${uuid}`)).toContainText(`1ª renovação em ${br(today())}`);
    await expect(tid(`benefit-request-details-${uuid}`)).toContainText("600,00");
    await shot("CA02-renovacao");
  });

  test("CA03 — além do limite a renovação não é oferecida (a evidência é a ausência do Renovar)", async () => {
    await openBenefits(1);
    const uuid = id(101);
    await expect(tid(`benefit-request-action-renew-${uuid}`)).toHaveCount(0);
    await expect(tid(`benefit-request-renew-block-${uuid}`)).toContainText(
      "Limite de renovações da competência atingido (1 de 1).",
    );
    await tid(`benefit-request-expand-${uuid}`).click();
    await expect(tid(`benefit-request-details-${uuid}`)).toContainText("1ª renovação");
    await tid(`benefit-request-${uuid}`).scrollIntoViewIfNeeded();
    await shot("CA03-limite");
  });

  test("CA04 — concessão pontual: sem início, fim previsto nem Renovar (a evidência é a ausência)", async () => {
    await as(social);
    await openBenefits(1);
    const uuid = id(108);
    await grant(uuid);
    await expect(tid(`benefit-request-status-${uuid}`)).toHaveText(/Concedida/);
    await expect(tid(`benefit-request-starts-on-${uuid}`)).toHaveCount(0);
    await expect(tid(`benefit-request-expected-end-${uuid}`)).toHaveCount(0);
    await expect(tid(`benefit-request-action-renew-${uuid}`)).toHaveCount(0);
    await tid(`benefit-request-${uuid}`).scrollIntoViewIfNeeded();
    await shot("CA04-pontual");
  });

  test("CA05 — valor informado: sem valor a concessão não é salva e o campo diz que é obrigatório", async () => {
    await as(social);
    await openBenefits(1);
    const uuid = id(109);
    await tid(`benefit-request-action-grant-${uuid}`).click();
    await expect(tid("benefit-grant-sheet")).toBeVisible();
    await tid("benefit-grant-opinion").fill(OPINION);
    await tid("benefit-grant-submit").click();
    await expect(tid("benefit-grant-amount-error")).toHaveText("O valor é obrigatório para este benefício.");
    await shot("CA05-valor-obrigatorio");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
    await expect(tid(`benefit-request-status-${uuid}`)).toHaveText(/Em análise/);
  });

  test("CA06 — solicitação vencida aparece Em atraso e o desfecho continua possível", async () => {
    await openBenefits(1);
    const uuid = id(105);
    await expect(tid(`benefit-request-overdue-${uuid}`)).toHaveText(/Em atraso/);
    // #11874 — o Master vê a solicitação, mas não registra o desfecho: sem as ações e a API recusa com 403.
    await expectNoOutcomeActions(uuid);
    const denied = await api("POST", `/families/${id(1)}/benefit-requests/${uuid}/grant`, {});
    expect(denied.status(), "Master concedendo").toBe(403);
    expect(((await denied.json()) as { error_code?: string }).error_code).toBe("outcome_requires_social_worker");

    await as(social);
    await openBenefits(1);
    await expect(tid(`benefit-request-overdue-${uuid}`)).toHaveText(/Em atraso/);
    await expect(tid(`benefit-request-action-grant-${uuid}`)).toBeVisible();
    await expect(tid(`benefit-request-action-deny-${uuid}`)).toBeVisible();
    await tid(`benefit-request-${uuid}`).scrollIntoViewIfNeeded();
    await shot("CA06-em-atraso");
  });

  test("CA07 — não concessão exige motivo; com motivo passa a Não concedida", async () => {
    await as(social);
    await openBenefits(1);
    const uuid = id(107);
    await tid(`benefit-request-action-deny-${uuid}`).click();
    await expect(tid("benefit-deny-dialog")).toBeVisible();
    await tid("benefit-deny-confirm").click();
    await expect(tid("benefit-deny-reason-error")).toBeVisible();
    await shot("CA07-motivo-obrigatorio");
    await tid("benefit-deny-reason").fill("Cenário E2E: família atendida por outro programa (fictício).");
    await tid("benefit-deny-opinion").fill(OPINION);
    await action("deny", uuid, "benefit-deny-confirm", "deny");
    await expect(tid(`benefit-request-status-${uuid}`)).toHaveText(/Não concedida/);
    await tid(`benefit-request-${uuid}`).scrollIntoViewIfNeeded();
    await shot("CA07-nao-concedida");
  });

  test("CA08 — família sem CPF: solicitação e concessão salvas sem alerta de documentação (a evidência é a ausência)", async () => {
    await openBenefits(2);
    await fillRequest(today(), "Cesta básica E2E 11731");
    await expect(tid("benefit-request-form-sheet")).not.toContainText(/CPF|document/i);
    const uuid = await submitRequest();
    await as(social);
    await openBenefits(2);
    await grant(uuid);
    await expect(tid(`benefit-request-status-${uuid}`)).toHaveText(/Concedida/);
    // A aba "Família" (montada em paralelo) tem a coluna "Documentação pendente" dos integrantes, anterior à HU: a
    // ausência é conferida no cartão da solicitação e na seção Benefícios.
    await expect(tid(`benefit-request-${uuid}`)).not.toContainText(/CPF|documenta[çc][ãa]o/i);
    await shot("CA08-sem-documento");
  });

  test("CA09 — família fora do critério de renda: a concessão é salva normalmente", async () => {
    await openBenefits(3);
    await fillRequest(today(), "Auxílio-moradia E2E 11731");
    const uuid = await submitRequest();
    await as(social);
    await openBenefits(3);
    await grant(uuid);
    await expect(tid(`benefit-request-status-${uuid}`)).toHaveText(/Concedida/);
    await shot("CA09-criterio-nao-bloqueia");
  });

  test("CA10 — encerramento antecipado com motivo: Encerrada em hoje e sem Renovar", async () => {
    await openBenefits(1);
    const uuid = id(103);
    await tid(`benefit-request-action-close-${uuid}`).click();
    await expect(tid("benefit-close-dialog")).toBeVisible();
    await choose(tid("benefit-close-reason"), "Mudança de município");
    await action("close", uuid, "benefit-close-confirm", "close");
    await expect(tid(`benefit-request-grant-situation-${uuid}`)).toContainText("Encerrada");
    await expect(tid(`benefit-request-action-renew-${uuid}`)).toHaveCount(0);
    await expect(tid(`benefit-request-ended-${uuid}`)).toContainText(br(today()));
    await expect(tid(`benefit-request-ended-${uuid}`)).toContainText("Mudança de município");
    await tid(`benefit-request-${uuid}`).scrollIntoViewIfNeeded();
    await shot("CA10-encerrada");
  });

  test("CA11 — fim previsto passado sem renovação nem encerramento: Encerrada por término", async () => {
    await openBenefits(1);
    const uuid = id(104);
    await expect(tid(`benefit-request-grant-situation-${uuid}`)).toHaveText(/Encerrada por término/);
    // D08: a renovação retroativa (data dentro da vigência) continua possível na concessão encerrada por término,
    // então o "Renovar" não some aqui (diferente do CA10).
    // HU #11731 (achado corrigido) — já encerrada por término: "Encerrar" não é oferecido e a API recusa.
    await expect(tid(`benefit-request-action-close-${uuid}`)).toHaveCount(0);
    const close = await api("POST", `/families/${id(1)}/benefit-requests/${uuid}/close`, {
      ended_on: iso(addDays(today(), -1)),
      end_reason: "moved_out",
    });
    expect(close.status(), "encerrar concessão encerrada por término").toBe(422);
    expect(((await close.json()) as { error_code?: string }).error_code).toBe("benefit_grant_already_ended");
    await tid(`benefit-request-${uuid}`).scrollIntoViewIfNeeded();
    await shot("CA11-por-termino");
  });

  for (const [label, k] of [["concessão", 8], ["renovação", 3]] as const) {
    test(`CA12 — 15.6 da unidade: a ${label} conta em Outros benefícios no mês dela`, async () => {
      const month = monthStart(k);
      await page.goto("/app/prestacao-contas/apuracao-atendimentos");
      await dismissPlatformUpdates(page);
      await expect(page.getByTestId("eventual-benefit-counters")).toBeVisible({ timeout: 15_000 });
      await choose(page.locator("#siap-exercise"), String(month.getFullYear()));
      await page.waitForTimeout(700);
      await choose(page.locator("#siap-month"), new RegExp(MONTHS[month.getMonth()], "i"));
      await page.waitForTimeout(700);
      const report = page.waitForResponse((r) => r.url().includes("/attendance-reports") && r.url().includes(UNIT));
      await choose(page.locator("#attendance-report-unit"), UNIT_NAME);
      expect((await report).status()).toBe(200);
      await page.waitForTimeout(700);
      await expect(page.getByTestId(`eventual-benefit-value-other_benefits-${UNIT}`)).toHaveText("1");
      const name = k === 8 ? "CA12-15-6-mes-da-concessao" : "CA12-15-6-mes-da-renovacao";
      // o layout rola num contêiner interno: um print dos filtros (exercício, mês, unidade) e outro do contador
      await shot(`${name}-filtros`);
      await page.getByTestId(`eventual-benefit-group-${UNIT}`).scrollIntoViewIfNeeded();
      await shot(name);
    });
  }

  // HU #11731 — reverificação do CA05/CA06 da #11729 (RN04), só exercitáveis agora que existe registro de família:
  // B6 "Auxílio pecúnia E2E 11731" tem a solicitação …113 (F6) pedida e concedida há 60 dias.
  test("#11729 CA05/CA06 — competência em uso: só encerrar; encerrar antes do último registro é recusado, depois é aceito", async () => {
    const benefit = id(16);
    const last = addDays(today(), -60);
    const show = await api("GET", `/benefit-catalog/${benefit}`);
    expect(show.status()).toBe(200);
    const competency = ((await show.json()) as { data: { competencies: Array<{ uuid: string; last_usage_on: string | null }> } })
      .data.competencies[0];
    expect(competency.last_usage_on).toBe(iso(last));

    // CA05 — em uso: sem Editar nem Excluir, com a explicação; a API recusa a exclusão.
    await page.goto(`/app/cadastros/beneficios/${benefit}`);
    await dismissPlatformUpdates(page);
    const card = page.getByTestId("benefit-competency").first();
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.getByTestId("benefit-competency-usage")).toHaveText(/Em uso/);
    await expect(card.getByTestId("benefit-competency-edit")).toHaveCount(0);
    await expect(card.getByTestId("benefit-competency-remove")).toHaveCount(0);
    await expect(card.getByTestId("benefit-competency-close")).toBeVisible();
    await expect(page.getByTestId("benefit-competency-in-use-hint").first()).toContainText(
      "Só pode ser encerrada. Para mudar a regra, crie uma nova competência.",
    );
    await shot("11729-CA05-em-uso-so-encerrar");
    const remove = await api("DELETE", `/municipal-benefits/${benefit}/competencies/${competency.uuid}`);
    expect(remove.status(), "excluir competência em uso").toBe(422);

    // CA06 — encerrar antes do último registro: a tela mostra o último registro e a API recusa.
    const before = await api("POST", `/municipal-benefits/${benefit}/competencies/${competency.uuid}/close`, {
      ends_on: iso(addDays(last, -1)),
    });
    expect(before.status(), "encerrar antes do último registro").toBe(422);
    expect(JSON.stringify(await before.json())).toContain(`o último é de ${br(last)}`);

    await card.getByTestId("benefit-competency-close").click();
    const dialog = page.getByTestId("close-competency-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("close-competency-last-usage")).toHaveText(`Último registro em ${br(last)}`);
    // Ontem (≥ último registro): encerrada já hoje. Encerrar hoje mantém "Vigente" até o fim do dia (fim inclusivo).
    await pickDate(dialog, "Fim da vigência", iso(addDays(today(), -1)));
    await shot("11729-CA06-encerrar-depois-do-ultimo-registro");
    const closed = page.waitForResponse((r) => r.url().includes(`/competencies/${competency.uuid}/close`));
    await page.getByTestId("close-competency-confirm").click();
    expect((await closed).status()).toBe(200);
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("benefit-competency-status").first()).toHaveText("Encerrada");
    await expect(card).toContainText(br(addDays(today(), -1)));
    await shot("11729-CA06-encerrada");
  });
  // RN17 — a correção da concessão entra na "Auditoria da organização" como "Correção", com antes → depois.
  test("RN17 — correção da concessão aparece na auditoria como Correção, com antes e depois", async () => {
    const uuid = id(104);
    const url = `/families/${id(1)}/benefit-requests/${uuid}`;
    const current = await api("GET", url);
    expect(current.status()).toBe(200);
    const grantedOn = ((await current.json()) as { data: { granted_on: string } }).data.granted_on;
    const [y, m, d] = grantedOn.split("-").map(Number);
    const before = new Date(y, m - 1, d);
    const after = addDays(before, 1);
    // #11874 — corrigir o desfecho também é da assistente social: o Master recebe 403; Ana corrige.
    const refused = await api("PUT", url, { granted_on: iso(after) });
    expect(refused.status(), "Master corrigindo a concessão").toBe(403);
    await as(social);
    const put = await api("PUT", url, { granted_on: iso(after) });
    expect(put.status(), "corrigir a data da concessão").toBe(200);

    await as(master);
    await page.goto("/app/auditoria");
    await dismissPlatformUpdates(page);
    await expect(page.getByTestId("tenant-audit-table")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("combobox", { name: "Tipo de ação" }).click();
    await page.getByRole("option", { name: "Correção", exact: true }).click();
    await page.getByTestId("tenant-audit-apply").click();
    await expect(page.getByTestId("tenant-audit-row").first()).toContainText("Correção", { timeout: 15_000 });
    await page.waitForTimeout(1500);
    // menu ⋮ da linha (padrão de listagem): abre o menu antes de "Ver detalhe"
    await page.getByTestId("tenant-audit-row").first().getByTestId("tenant-audit-actions-trigger").click();
    await page.getByTestId("tenant-audit-row").first().page().getByTestId("tenant-audit-view-detail").click();
    const detail = page.getByTestId("tenant-audit-detail");
    await expect(detail).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("tenant-audit-detail-event")).toContainText("Correção");
    await expect(detail.getByTestId("audit-value-changes")).toContainText(`${br(before)} → ${br(after)}`);
    await shot("RN17-auditoria-correcao");
  });
});
