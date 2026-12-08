import { test, expect, type Page } from '@playwright/test';
import { E2E_API_BASE_URL, isApiAvailable } from './helpers/env';

/**
 * HOTFIX-01 — traditional consumer registration, end to end in the browser (wizard: Cuenta → Perfil → Tus datos → Legales).
 * Regression: «Continuar» in «Tus datos» did nothing (no request, no message) because the step validation omitted the names.
 *
 * Needs the API (E2E_API_BASE_URL) with tenant-demo, published SIGNUP legal documents and a database where creating
 * users is acceptable (use the isolated M8 environment, never production). All data is fictitious.
 * Optional: E2E_MAILPIT_URL (e.g. http://127.0.0.1:58025) enables the verification-email + login checks.
 */
const PASSWORD = 'M8-test-Passw0rd!';
const MAILPIT = process.env.E2E_MAILPIT_URL?.replace(/\/$/, '');
const REGISTER_URL = /\/auth\/register(\?|$)/;

function uniqueEmail(tag: string): string {
  return `hf01.${tag}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@m8-test.invalid`;
}

async function fillAccount(page: Page, email: string, names = { firstName: 'Prueba', lastName: 'Hotfix' }) {
  await page.goto('/register');
  await page.fill('input[name=firstName]', names.firstName);
  await page.fill('input[name=lastName]', names.lastName);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', PASSWORD);
  await page.fill('input[name=confirmPassword]', PASSWORD);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: /^Comprador/ }).click();
  await expect(page.locator('input[name=phone]')).toBeVisible();
}

async function fillBuyer(page: Page, phone = '+54 9 11 2345 6789', birth = '1990-05-10') {
  await page.fill('input[name=phone]', phone);
  await page.fill('input[name=dateOfBirth]', birth);
}

async function acceptLegal(page: Page) {
  const boxes = page.locator('input[type=checkbox]');
  await expect(boxes.first()).toBeVisible();
  for (const box of await boxes.all()) await box.check();
}

function trackRegisterRequests(page: Page): { count: () => number } {
  let n = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && REGISTER_URL.test(r.url())) n += 1;
  });
  return { count: () => n };
}

function isoYearsAgo(years: number, extraDays = 0): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() + extraDays);
  return d.toISOString().slice(0, 10);
}

test.describe('Registro tradicional de consumidores (HOTFIX-01)', () => {
  test.beforeEach(() => {
    test.skip(!isApiAvailable(), `API en ${E2E_API_BASE_URL} no disponible`);
  });

  test('registro válido: avanza por los 4 pasos, envía una petición y redirige a /login', async ({ page, request }) => {
    const email = uniqueEmail('ok');
    const reg = trackRegisterRequests(page);
    await fillAccount(page, email);
    await fillBuyer(page);
    // Optional commercial consent stays optional: not ticked, the sign-up must work.
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByRole('button', { name: 'Crear cuenta' })).toBeVisible();
    await acceptLegal(page);
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await expect(page).toHaveURL(/\/login\?registered=1&verifyEmail=1/);
    expect(reg.count()).toBe(1);

    if (MAILPIT) {
      let link: string | null = null;
      await expect
        .poll(
          async () => {
            const res = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
            const list = (await res.json()) as { messages?: { ID: string; Subject: string }[] };
            // The welcome mail also exists: the verification mail is the one with the verify-email link.
            for (const m of list.messages ?? []) {
              const msg = (await (await request.get(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as { Text?: string };
              link = msg.Text?.match(/https?:\/\/\S*verify-email\S*/)?.[0] ?? null;
              if (link) return true;
            }
            return false;
          },
          { timeout: 20_000 },
        )
        .toBe(true);
      // The mail origin comes from the API's APP_URL (not the web under test): keep only path + token.
      const verifyUrl = new URL(link!);
      await page.goto(verifyUrl.pathname + verifyUrl.search);
      await expect(page.getByText(/verific|confirmad|listo|éxito/i).first()).toBeVisible({ timeout: 20_000 });
      await page.goto('/login');
      await page.getByLabel(/email/i).fill(email);
      await page.getByLabel(/contraseña|password/i).first().fill(PASSWORD);
      await page.getByRole('button', { name: /iniciar sesión|sign in|ingresar/i }).last().click();
      await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
    }
  });

  test('consentimiento comercial opcional tildado: el registro se completa (solo una intención, nunca un consentimiento)', async ({ page }) => {
    const reg = trackRegisterRequests(page);
    await fillAccount(page, uniqueEmail('consent'));
    await fillBuyer(page);
    const commercial = page.locator('input[name=commercialEmail]');
    await expect(commercial).not.toBeChecked(); // never pre-checked
    await commercial.check();
    await page.getByRole('button', { name: 'Continuar' }).click();
    await acceptLegal(page);
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await expect(page).toHaveURL(/\/login\?registered=1&verifyEmail=1/, { timeout: 20_000 });
    expect(reg.count()).toBe(1);
  });

  test('menor de 18 años: muestra el error en el paso y no envía la petición', async ({ page }) => {
    const reg = trackRegisterRequests(page);
    await fillAccount(page, uniqueEmail('minor'));
    await fillBuyer(page, undefined, isoYearsAgo(18, 1));
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByText(/mayor de 18 años para registrarte/i)).toBeVisible();
    await expect(page.locator('input[name=phone]')).toBeVisible();
    expect(reg.count()).toBe(0);
  });

  test('teléfono inválido: muestra el error y no envía la petición', async ({ page }) => {
    const reg = trackRegisterRequests(page);
    await fillAccount(page, uniqueEmail('phone'));
    await fillBuyer(page, '12345');
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByText(/teléfono válido/i)).toBeVisible();
    expect(reg.count()).toBe(0);
  });

  test('sin aceptar los legales obligatorios: muestra el error y no envía la petición', async ({ page }) => {
    const reg = trackRegisterRequests(page);
    await fillAccount(page, uniqueEmail('legal'));
    await fillBuyer(page);
    await page.getByRole('button', { name: 'Continuar' }).click();
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await expect(page.locator('[role=alert]').filter({ hasText: /\S/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Crear cuenta' })).toBeVisible();
    expect(reg.count()).toBe(0);
  });

  test('error de nombre devuelto por la API: vuelve al paso 1 con el error y los datos conservados', async ({ page }) => {
    await page.route(REGISTER_URL, (route) =>
      route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          statusCode: 400,
          code: 'PROFILE_INVALID',
          message: 'Perfil inválido',
          details: [{ field: 'firstName', message: 'Este dato es obligatorio.' }],
        }),
      }),
    );
    const email = uniqueEmail('srvname');
    await fillAccount(page, email);
    await fillBuyer(page);
    await page.getByRole('button', { name: 'Continuar' }).click();
    await acceptLegal(page);
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await expect(page.locator('input[name=firstName]')).toBeVisible();
    await expect(page.getByText('Este dato es obligatorio.')).toBeVisible();
    await expect(page.locator('input[name=firstName]')).toHaveValue('Prueba');
    await expect(page.locator('input[name=email]')).toHaveValue(email);
    await expect(page.locator('input[name=password]')).toHaveValue(PASSWORD);
  });

  test('error controlado de la API: muestra un mensaje comprensible y permite reintentar', async ({ page }) => {
    await page.route(REGISTER_URL, (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ statusCode: 500, message: 'Internal error' }) }),
    );
    await fillAccount(page, uniqueEmail('api500'));
    await fillBuyer(page);
    await page.getByRole('button', { name: 'Continuar' }).click();
    await acceptLegal(page);
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    const alert = page.locator('[data-register-error-summary]');
    await expect(alert).toBeVisible();
    await expect(alert).not.toContainText(/internal error|stack|prisma/i);
    await expect(page.getByRole('button', { name: 'Crear cuenta' })).toBeEnabled();
  });

  test('clic repetido sobre «Crear cuenta»: una sola petición de registro', async ({ page }) => {
    const reg = trackRegisterRequests(page);
    await page.route(REGISTER_URL, async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      await route.continue();
    });
    await fillAccount(page, uniqueEmail('dbl'));
    await fillBuyer(page);
    await page.getByRole('button', { name: 'Continuar' }).click();
    await acceptLegal(page);
    // The label changes while submitting («Creando cuenta…»), so the locator must not depend on it.
    const create = page.locator('button', { hasText: /crear cuenta|creando/i }).last();
    await create.dblclick();
    await create.click({ force: true, noWaitAfter: true, timeout: 2_000 }).catch(() => undefined);
    await page.waitForTimeout(300);
    await create.click({ force: true, noWaitAfter: true, timeout: 2_000 }).catch(() => undefined);
    await expect(page).toHaveURL(/\/login\?registered=1/, { timeout: 20_000 });
    expect(reg.count()).toBe(1);
  });

  test('email ya registrado: vuelve al paso 1 con el error en el email', async ({ page }) => {
    const email = uniqueEmail('dup');
    for (const attempt of [1, 2]) {
      await fillAccount(page, email);
      await fillBuyer(page);
      await page.getByRole('button', { name: 'Continuar' }).click();
      await acceptLegal(page);
      await page.getByRole('button', { name: 'Crear cuenta' }).click();
      if (attempt === 1) await expect(page).toHaveURL(/\/login\?registered=1/, { timeout: 20_000 });
    }
    await expect(page.locator('input[name=email]')).toBeVisible();
    await expect(page.getByText(/ya existe una cuenta|ya está registrado|ya existe/i).first()).toBeVisible();
  });
});
