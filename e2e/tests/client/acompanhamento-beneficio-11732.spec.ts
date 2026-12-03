import fs from "node:fs";
import path from "node:path";
import { expect, type APIResponse, type Browser, type Locator, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11732 — acompanhamento da família que recebe benefício (CA01–CA08). Spec MANUAL no project `chromium-tenant`.
 *
 * Arranjo (`throttle:6,1` — 3 logins novos): 1) sessão herdada do `chromium-tenant` = técnica do CRAS Centro
 * (`E2E_CLIENT_OPERADOR_*`): CA01, CA03, CA04, CA05, CA06 (registro) e CA07; 2) Master (`E2E_CLIENT_MASTER_*`) só para
 * ler a apuração 15.6 antes e depois (a rota `attendance-reports` exige `attendance-reports.view`, que o Operacional
 * não tem); 3) técnico do CREAS (`E2E_CLIENT_CREAS_OPERADOR_*`): CA02 e a contraprova do CA07; 4) técnico do CREAS Sul
 * (`E2E_CLIENT_CREAS_SUL_TECNICO_*`): CA08.
 *
 * Massa: `E2EBenefitFollowUp11732Seeder` (reaplicar antes da rodada; 65 s depois do E2E-073). Credenciais só por
 * variável de ambiente; nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava prints e JSONs em
 * `e2e/reports/11732-acompanhamento-beneficio-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8000";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11732-acompanhamento-beneficio-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011732${String(n).padStart(3, "0")}`;

const F1 = id(1); // Souza — PAEFI no CREAS; R1 com um registro da massa
const F2 = id(2); // Lima — sem PAIF/PAEFI; R2 sem registro; R3 encerrada por término
const F3 = id(3); // sensível — R4 (sensível, CREAS) com registro do CREAS; R5 do CRAS Centro
const F4 = id(4); // sem vínculo com o CREAS Sul
const R1 = id(101);
const R2 = id(102);
const R3 = id(103);
const R4 = id(104);
const R5 = id(105);
const UNIT_CENTRO = "00000000-0000-4000-8000-0000000e0001";
const UNIT_CREAS = "00000000-0000-4000-8000-0000000e0002";
const SENSITIVE_NAME = "Auxílio-aluguel sensível E2E 11732";
const NOTE_TEXT_CRAS = "Registro de acompanhamento E2E 11732 — visita de rotina à família.";
const NOTE_TEXT_CREAS = "Registro de acompanhamento E2E 11732 — contato do CREAS com a família.";
const FOLLOW_UP_KEYS = ["families_in_follow_up", "new_families"] as const;

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
test.describe.configure({ mode: "serial" });

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

const br = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function saveJson(name: string, status: number, body: unknown): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await fs.promises.writeFile(path.join(SHOTS, `${name}.json`), `${JSON.stringify({ status, body }, null, 2)}\n`);
}

async function api(page: Page, method: "GET" | "DELETE", url: string): Promise<APIResponse> {
  const cookies = await page.context().cookies();
  const xsrf = decodeURIComponent(cookies.find((c) => c.name === "XSRF-TOKEN")?.value ?? "");
  return page.context().request.fetch(`${API_BASE}/api/client${url}`, {
    method,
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

const tid = (page: Page, testId: string): Locator => page.locator(`[data-testid="${testId}"]:visible`);

async function loginPage(browser: Browser, cpfVar: string, pwdVar: string): Promise<Page> {
  const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
  await page.goto("/auth/login");
  await loginAsTenantUser(page, credential(cpfVar), credential(pwdVar), { tenantUuid: TENANT_UUID });
  await dismissPlatformUpdates(page);
  return page;
}

/** Abre a seção "Acompanhamento do benefício" da família e devolve o JSON do resumo. */
async function openSection(page: Page, family: string): Promise<string> {
  const summary = page.waitForResponse(
    (r) => r.url().includes(`/families/${family}/benefit-follow-ups`) && r.request().method() === "GET",
  );
  await page.goto(`/app/cadastros/familias/${family}?tab=acompanhamento-beneficio`);
  await dismissPlatformUpdates(page);
  await expect(tid(page, "benefit-follow-up-block").first()).toBeVisible({ timeout: 15_000 });
  const body = JSON.stringify(await (await summary).json().catch(() => ({})));
  await page.waitForTimeout(700);
  return body;
}

/** Registra o acompanhamento da concessão pelo botão do card; espera o 201 do POST de anotação. */
async function register(
  page: Page,
  request: string,
  text: string,
  unitName = "E2E CRAS Centro",
): Promise<Record<string, unknown>> {
  await tid(page, `benefit-follow-up-register-${request}`).click();
  const sheet = tid(page, "family-note-form-sheet");
  await expect(sheet).toBeVisible();
  await expect(tid(page, "family-note-benefit-request")).toBeVisible();
  await page.waitForTimeout(700);
  // Com mais de uma lotação o formulário não pré-escolhe a unidade que assina (regra geral da anotação).
  const unitSelect = tid(page, "family-note-unit-select");
  if ((await unitSelect.textContent())?.includes("Selecione a unidade")) {
    await unitSelect.click();
    await page.getByRole("option", { name: unitName, exact: true }).click();
  }
  await tid(page, "family-note-content").fill(text);
  const post = page.waitForResponse((r) => /\/families\/[^/]+\/notes$/.test(r.url()) && r.request().method() === "POST");
  await tid(page, "family-note-submit").click();
  const res = await post;
  expect(res.status(), "POST da anotação vinculada").toBe(201);
  const payload = JSON.parse(res.request().postData() ?? "{}") as Record<string, unknown>;
  expect(payload.benefit_request_uuid).toBe(request);
  expect(payload.block).toBe("eventual_benefits");
  await expect(sheet).toBeHidden({ timeout: 15_000 });
  await page.waitForTimeout(700);
  return ((await res.json()) as { data: Record<string, unknown> }).data;
}

/** Abre os registros da concessão (idempotente: depois de salvar, o card pode continuar expandido). */
async function expandRecords(page: Page, request: string): Promise<Locator> {
  const records = tid(page, `benefit-follow-up-records-${request}`);
  if ((await records.count()) === 0) await tid(page, `benefit-follow-up-toggle-${request}`).click();
  await expect(records).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700);
  return records;
}

type Counters = Record<string, unknown>;

/** Contadores do acompanhamento familiar (15.6/15.7) do CRAS Centro e do CREAS no mês corrente. */
async function followUpCounters(master: Page): Promise<Record<string, Counters>> {
  const now = new Date();
  const out: Record<string, Counters> = {};
  for (const unit of [UNIT_CENTRO, UNIT_CREAS]) {
    const res = await api(
      master,
      "GET",
      `/attendance-reports?exercise=${now.getFullYear()}&reference_month=${now.getMonth() + 1}&social_unit_uuid=${unit}`,
    );
    expect(res.status(), `apuração da unidade ${unit}`).toBe(200);
    const body = (await res.json()) as { data: { units: { uuid: string; counters: Counters }[] } };
    const row = body.data.units.find((u) => u.uuid === unit);
    expect(row, `unidade ${unit} na apuração`).toBeTruthy();
    out[unit] = Object.fromEntries(FOLLOW_UP_KEYS.map((k) => [k, row!.counters[k] ?? null]));
  }
  return out;
}

test.describe("HU #11732 — técnica do CRAS Centro", () => {
  test("CA01 — registrar o acompanhamento da concessão em curso: registro vinculado e data do último acompanhamento atualizada", async ({
    page,
  }) => {
    await openSection(page, F1);
    const card = tid(page, `benefit-follow-up-card-${R1}`);
    await expect(card).toBeVisible();
    await expect(tid(page, `benefit-follow-up-situation-${R1}`)).toContainText("Em andamento");
    await expect(tid(page, `benefit-follow-up-last-${R1}`)).toContainText("Último acompanhamento em");
    await expect(tid(page, `benefit-follow-up-last-${R1}`)).not.toContainText(br(new Date()));
    await expect(tid(page, `benefit-follow-up-toggle-${R1}`)).toContainText("Ver registros (1)");

    const text = "Registro de acompanhamento E2E 11732 — visita feita à família (CA01).";
    const note = await register(page, R1, text);
    expect((note.benefit_request as { uuid: string }).uuid).toBe(R1);
    await expect(page.getByText("Acompanhamento registrado.").first()).toBeVisible();

    await expect(tid(page, `benefit-follow-up-last-${R1}`)).toContainText(`Último acompanhamento em ${br(new Date())}`);
    await expect(tid(page, `benefit-follow-up-toggle-${R1}`)).toContainText("Ver registros (2)");
    const records = await expandRecords(page, R1);
    const item = records.locator('[data-testid="family-note-item"]').filter({ hasText: text });
    await expect(item).toBeVisible();
    await expect(item.getByTestId("family-note-benefit-request-chip")).toContainText("Auxílio-moradia E2E 11732");
    await expect(item.getByTestId("family-note-signature")).toContainText(/E2E CRAS Centro/);
    await card.scrollIntoViewIfNeeded();
    await shot(page, "CA01-registro-e-ultimo-acompanhamento");
  });

  test("CA03 — sem ação de excluir; nova anotação corrige mantendo as duas; a autora usa Corrigir e o texto anterior fica em Versões anteriores", async ({
    page,
  }) => {
    await openSection(page, F1);
    const records = await expandRecords(page, R1);
    // A evidência é a ausência: nenhum "Excluir" na seção nem no registro.
    await expect(tid(page, "benefit-follow-up-block").first().getByRole("button", { name: /excluir/i })).toHaveCount(0);
    await expect(tid(page, "benefit-follow-up-block").first().getByText(/excluir/i)).toHaveCount(0);
    await shot(page, "CA03-sem-excluir");

    const seeded = records.locator('[data-testid="family-note-item"]').filter({ hasText: NOTE_TEXT_CRAS });
    await expect(seeded).toBeVisible();
    const del = await api(page, "DELETE", `/families/${F1}/notes/${id(201)}`);
    expect(del.status(), "DELETE do registro").toBe(405);
    await saveJson("CA03-delete-405", del.status(), await del.json().catch(() => ({})));

    // Nova anotação que corrige: as duas ficam no histórico.
    const fix = "Registro de acompanhamento E2E 11732 — complemento que corrige o registro anterior (CA03).";
    await register(page, R1, fix);
    const after = await expandRecords(page, R1);
    await expect(after.locator('[data-testid="family-note-item"]').filter({ hasText: fix })).toBeVisible();
    await expect(after.locator('[data-testid="family-note-item"]').filter({ hasText: NOTE_TEXT_CRAS })).toBeVisible();

    // "Corrigir" da autora (mecanismo único da #11400).
    const own = after.locator('[data-testid="family-note-item"]').filter({ hasText: NOTE_TEXT_CRAS });
    await own.getByTestId("family-note-correct").click();
    await expect(tid(page, "family-note-correction-sheet")).toBeVisible();
    const corrected = "Registro de acompanhamento E2E 11732 — visita de rotina à família, texto corrigido (CA03).";
    await tid(page, "family-note-correction-content").fill(corrected);
    const put = page.waitForResponse((r) => r.url().includes(`/notes/${id(201)}`) && r.request().method() === "PUT");
    await tid(page, "family-note-correction-submit").click();
    expect((await put).status()).toBe(200);
    await page.waitForTimeout(700);

    const revisedItem = tid(page, `benefit-follow-up-records-${R1}`)
      .locator('[data-testid="family-note-item"]')
      .filter({ hasText: corrected });
    await expect(revisedItem).toBeVisible({ timeout: 15_000 });
    await expect(revisedItem.getByTestId("family-note-revised")).toContainText(/Corrigida por .+ em /);
    await shot(page, "CA03-corrigida");
    await revisedItem.getByTestId("family-note-revisions").click();
    await expect(tid(page, "revision-history-content").first()).toContainText(NOTE_TEXT_CRAS);
    await shot(page, "CA03-versoes-anteriores");
    await page.keyboard.press("Escape");
  });

  test("CA04 — concessão sem registro: Sem acompanhamento registrado, sem alerta, e a renovação continua possível", async ({
    page,
  }) => {
    await openSection(page, F2);
    const card = tid(page, `benefit-follow-up-card-${R2}`);
    await expect(card).toBeVisible();
    await expect(tid(page, `benefit-follow-up-last-${R2}`)).toHaveText("Sem acompanhamento registrado");
    // A evidência é a ausência: nenhum alerta, prazo ou contagem de dias no card.
    await expect(card.locator('[role="alert"]')).toHaveCount(0);
    await expect(card).not.toContainText(/atraso|alerta|dias sem|pendente/i);
    await expect(tid(page, `benefit-follow-up-toggle-${R2}`)).toHaveCount(0);
    // R3 encerrada por término na lista "Encerradas".
    await expect(tid(page, "benefit-follow-up-ended").locator(`[data-testid="benefit-follow-up-card-${R3}"]`)).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await shot(page, "CA04-sem-acompanhamento-sem-alerta");

    // Renovar R2 pela seção Benefícios, sem nenhum registro de acompanhamento.
    await page.goto(`/app/cadastros/familias/${F2}?tab=beneficios`);
    await dismissPlatformUpdates(page);
    await expect(tid(page, `benefit-request-action-renew-${R2}`)).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(700);
    await tid(page, `benefit-request-action-renew-${R2}`).click();
    await expect(tid(page, "benefit-renew-dialog")).toBeVisible();
    const renewal = page.waitForResponse((r) => r.url().includes(`/${R2}/renewals`) && r.request().method() === "POST");
    await tid(page, "benefit-renew-confirm").click();
    expect((await renewal).status(), "renovação sem acompanhamento").toBe(201);
    await page.waitForTimeout(700);
    await tid(page, `benefit-request-${R2}`).scrollIntoViewIfNeeded();
    await shot(page, "CA04-renovada-sem-acompanhamento");
  });

  test("CA05 — sem PAIF/PAEFI: atalho para o ingresso, sem obrigar; o registro do benefício é aceito sem usar o atalho", async ({
    page,
  }) => {
    const summary = await openSection(page, F2);
    expect(summary).toContain('"paif_paefi_active":false');
    const shortcut = tid(page, "benefit-follow-up-admission-shortcut");
    await expect(shortcut).toContainText("A família não tem acompanhamento PAIF ou PAEFI vigente.");
    await expect(tid(page, "benefit-follow-up-admission-action")).toContainText(
      "Registrar ingresso no acompanhamento familiar",
    );
    await shot(page, "CA05-atalho");

    // Nada obriga a usar o atalho: o acompanhamento do benefício é registrado direto.
    await register(page, R2, "Registro de acompanhamento E2E 11732 — sem ingresso no PAIF (CA05).");
    await expect(tid(page, `benefit-follow-up-last-${R2}`)).toContainText("Último acompanhamento em");

    // O atalho abre a seção "Acompanhamento" com o ingresso.
    await tid(page, "benefit-follow-up-admission-action").click();
    await expect(page).toHaveURL(/tab=acompanhamento(&|$)/, { timeout: 15_000 });
    await expect(tid(page, "follow-up-form-sheet")).toBeVisible({ timeout: 15_000 });
    await expect(page).not.toHaveURL(/admit=1/);
    await shot(page, "CA05-ingresso-aberto");
  });

  test("CA06 — o registro do benefício não altera os contadores do acompanhamento familiar (15.6) do CRAS Centro e do CREAS", async ({
    page,
    browser,
  }) => {
    const master = await loginPage(browser, "E2E_CLIENT_MASTER_CPF", "E2E_CLIENT_MASTER_PASSWORD");
    try {
      const before = await followUpCounters(master);

      await openSection(page, F3);
      await register(page, R5, "Registro de acompanhamento E2E 11732 — não conta no 15.6 (CA06).");

      const after = await followUpCounters(master);
      expect(after).toEqual(before);
      await saveJson("CA06-15-6-antes", 200, before);
      await saveJson("CA06-15-6-depois", 200, after);

      await master.goto("/app/prestacao-contas/apuracao-atendimentos");
      await dismissPlatformUpdates(master);
      await expect(master.getByTestId("follow-up-counters")).toBeVisible({ timeout: 15_000 });
      const report = master.waitForResponse((r) => r.url().includes("/attendance-reports") && r.url().includes(UNIT_CENTRO));
      await master.locator("#attendance-report-unit").click();
      await master.getByRole("option", { name: "E2E CRAS Centro" }).first().click();
      expect((await report).status()).toBe(200);
      await master.waitForTimeout(700);
      await master.getByTestId(`follow-up-unit-${UNIT_CENTRO}`).scrollIntoViewIfNeeded();
      await shot(master, "CA06-15-6-cras-centro");
    } finally {
      await master.close();
    }
  });

  test("CA07 — benefício sensível: o CRAS Centro não vê a concessão nem o registro, nem na aba Anotações (a evidência é a ausência)", async ({
    page,
  }) => {
    const summary = await openSection(page, F3);
    expect(summary).not.toContain(R4);
    expect(summary).not.toContain(SENSITIVE_NAME);
    expect(summary).toContain(R5);
    await expect(tid(page, `benefit-follow-up-card-${R5}`)).toBeVisible();
    await expect(page.locator(`[data-testid="benefit-follow-up-card-${R4}"]`)).toHaveCount(0);
    await expect(page.getByText(SENSITIVE_NAME)).toHaveCount(0);
    await shot(page, "CA07-cras-secao-sem-sensivel");

    const notes = page.waitForResponse(
      (r) => r.url().includes(`/families/${F3}/notes`) && !r.url().includes("options") && r.request().method() === "GET",
    );
    await page.goto(`/app/cadastros/familias/${F3}?tab=anotacoes`);
    await dismissPlatformUpdates(page);
    const notesBody = JSON.stringify(await (await notes).json().catch(() => ({})));
    expect(notesBody).not.toContain(NOTE_TEXT_CREAS);
    expect(notesBody).not.toContain(id(202));
    await page.waitForTimeout(700);
    await expect(page.getByText(NOTE_TEXT_CREAS)).toHaveCount(0);
    await shot(page, "CA07-cras-anotacoes-sem-sensivel");

    const filtered = await api(page, "GET", `/families/${F3}/notes?benefit_request_uuid=${R4}`);
    expect(filtered.status(), "filtro pela concessão sensível").toBe(404);
    const filteredBody = await filtered.json().catch(() => ({}));
    expect(JSON.stringify(filteredBody)).not.toContain(SENSITIVE_NAME);
    await saveJson("CA07-cras-notes-filtro-404", filtered.status(), filteredBody);
  });
});

test.describe("HU #11732 — técnico do CREAS", () => {
  let creas: Page;

  test.beforeAll(async ({ browser }) => {
    creas = await loginPage(browser, "E2E_CLIENT_CREAS_OPERADOR_CPF", "E2E_CLIENT_CREAS_OPERADOR_PASSWORD");
  });

  test.afterAll(async () => {
    await creas?.close();
  });

  test("CA02 — o CREAS que acompanha vê a concessão registrada pelo CRAS Centro e registra o acompanhamento", async () => {
    await openSection(creas, F1);
    const card = tid(creas, `benefit-follow-up-card-${R1}`);
    await expect(card).toBeVisible();
    await expect(card).toContainText("E2E CRAS Centro");
    const text = "Registro de acompanhamento E2E 11732 — contato do CREAS que acompanha a família (CA02).";
    await register(creas, R1, text, "E2E CREAS");
    await expect(tid(creas, `benefit-follow-up-last-${R1}`)).toContainText(`Último acompanhamento em ${br(new Date())}`);
    const records = await expandRecords(creas, R1);
    const item = records.locator('[data-testid="family-note-item"]').filter({ hasText: text });
    await expect(item).toBeVisible();
    await expect(item.getByTestId("family-note-signature")).toContainText(/E2E CREAS/);
    await card.scrollIntoViewIfNeeded();
    await shot(creas, "CA02-creas-registra");
  });

  test("CA07 — contraprova: o CREAS (unidade que concedeu e acompanha) vê a concessão sensível e o registro", async () => {
    await openSection(creas, F3);
    const card = tid(creas, `benefit-follow-up-card-${R4}`);
    await expect(card).toBeVisible();
    await expect(card).toContainText(SENSITIVE_NAME);
    const records = await expandRecords(creas, R4);
    await expect(records.locator('[data-testid="family-note-item"]').filter({ hasText: NOTE_TEXT_CREAS })).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await shot(creas, "CA07-creas-ve-sensivel");
  });
});

test.describe("HU #11732 — técnico do CREAS Sul", () => {
  test("CA08 — unidade sem vínculo com a família: acesso negado com o motivo", async ({ browser }) => {
    const sul = await loginPage(browser, "E2E_CLIENT_CREAS_SUL_TECNICO_CPF", "E2E_CLIENT_CREAS_SUL_TECNICO_PASSWORD");
    try {
      await sul.goto(`/app/cadastros/familias/${F4}?tab=acompanhamento-beneficio`);
      await dismissPlatformUpdates(sul);
      const denied = sul.getByTestId("family-access-denied");
      await expect(denied).toBeVisible({ timeout: 15_000 });
      await expect(denied).not.toBeEmpty();
      await expect(sul.locator('[data-testid="benefit-follow-up-block"]')).toHaveCount(0);
      await shot(sul, "CA08-negativa-com-motivo");

      const res = await api(sul, "GET", `/families/${F4}/benefit-follow-ups`);
      expect(res.status()).toBe(403);
      const body = (await res.json().catch(() => ({}))) as { error_code?: string; message?: string };
      expect(body.error_code).toBe("unit_not_assigned");
      expect(body.message ?? "").not.toBe("");
      expect(JSON.stringify(body)).not.toContain("E2E 11732");
      await saveJson("CA08-creas-sul-403", res.status(), body);
    } finally {
      await sul.close();
    }
  });
});
