import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { GastroPublicEventSyncService } from '../../src/modules/gastro/gastro-public-event-sync.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { hashPassword } from './password-crypto';

/**
 * V3.4-E3.2 — Multi-process NestJS HTTP + throwaway PostgreSQL fixture harness.
 * Spawns genuine separate OS Node processes (`dist/main.js`) so multi-instance concurrency and
 * server restart tests share ZERO in-memory state (100% coordinated via PostgreSQL).
 */

export type StartedApiInstance = {
  proc: ChildProcess;
  baseUrl: string;
  close: () => Promise<void>;
};

async function findFreeLocalPort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as AddressInfo).port;
      srv.close((err) => (err ? reject(err) : resolvePort(port)));
    });
    srv.on('error', reject);
  });
}

export async function startEphemeralApiInstance(
  envOverrides: Record<string, string> = {},
): Promise<StartedApiInstance> {
  const port = await findFreeLocalPort();
  const apiRoot = resolve(__dirname, '../..');
  const distMain = resolve(apiRoot, 'dist/main.js');
  const baseUrl = `http://127.0.0.1:${port}`;

  let stderrBuf = '';
  const proc = spawn(process.execPath, [distMain], {
    cwd: apiRoot,
    env: {
      ...process.env,
      PORT: String(port),
      ...envOverrides,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  proc.stderr?.on('data', (chunk: Buffer) => {
    stderrBuf += chunk.toString('utf8');
  });

  const deadline = Date.now() + 20_000;
  let ready = false;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`API child exited early (${proc.exitCode}): ${stderrBuf}`);
    }
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      /* wait for listen */
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  if (!ready) {
    proc.kill();
    throw new Error(`Timed out waiting for API instance on ${baseUrl}. Stderr: ${stderrBuf}`);
  }

  return {
    proc,
    baseUrl,
    close: async () => {
      if (proc.exitCode !== null) return;
      await new Promise<void>((resolveClose) => {
        const timer = setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {
            /* ignore */
          }
          resolveClose();
        }, 3_000);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolveClose();
        });
        proc.kill();
      });
    },
  };
}

export async function httpJson<T = Record<string, unknown>>(
  baseUrl: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  options: {
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.headers ?? {}),
  };
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, body: parsed as T };
}

export type E32SeededWorld = {
  tag: string;
  password: string;
  tenantA: string;
  tenantB: string;
  users: {
    userA: { id: string; email: string };
    adminA: { id: string; email: string };
    adminBackupA: { id: string; email: string };
    deletableUserA: { id: string; email: string };
    gastroOwnerA: { id: string; email: string };
    producerOwnerA: { id: string; email: string };
    hotelOwnerA: { id: string; email: string };
    referrerA: { id: string; email: string };
    scannerA: { id: string; email: string; username: string; scannerAccountId: string };
    userB: { id: string; email: string };
  };
  /** Public APPROVED events of the still-restricted categories (representative data for the gate checks). */
  restrictedEventIds: { event: string; hotel: string };
  gastroProfileId: string;
  gastroPublicEventId: string;
  gastroDiscountId: string;
};

export async function withE32SeededWorld(
  fn: (prisma: PrismaClient, world: E32SeededWorld) => Promise<void>,
): Promise<void> {
  const prisma = new PrismaService();
  await prisma.$connect();
  const tag = `e32-${randomBytes(4).toString('hex')}`;
  const password = 'TestPassword123!';
  const pwHash = hashPassword(password);
  const now = new Date();

  const tenantARow = await prisma.tenant.create({ data: { name: `E32 Tenant A ${tag}` } });
  const tenantBRow = await prisma.tenant.create({ data: { name: `E32 Tenant B ${tag}` } });

  try {
    const mkUser = (
      tenantId: string,
      slug: string,
      role: 'USER' | 'ADMIN' | 'GASTRO_OWNER' | 'PRODUCER_OWNER' | 'HOTEL_OWNER' | 'REFERRER' | 'SCANNER',
      username?: string,
    ) =>
      prisma.user.create({
        data: {
          tenantId,
          email: `${slug}-${tag}@e32.test`,
          username: username ?? null,
          passwordHash: pwHash,
          firstName: slug,
          lastName: 'E32',
          role,
          status: 'ACTIVE',
          emailVerified: now,
        },
      });

    const [
      userA,
      adminA,
      adminBackupA,
      deletableUserA,
      gastroOwnerA,
      producerOwnerA,
      hotelOwnerA,
      referrerA,
      scannerUserA,
      userB,
    ] = await Promise.all([
      mkUser(tenantARow.id, 'usera', 'USER'),
      mkUser(tenantARow.id, 'admina', 'ADMIN'),
      mkUser(tenantARow.id, 'adminbackup', 'ADMIN'),
      mkUser(tenantARow.id, 'deleteme', 'USER'),
      mkUser(tenantARow.id, 'gastro', 'GASTRO_OWNER'),
      mkUser(tenantARow.id, 'producer', 'PRODUCER_OWNER'),
      mkUser(tenantARow.id, 'hotel', 'HOTEL_OWNER'),
      mkUser(tenantARow.id, 'referrer', 'REFERRER'),
      mkUser(tenantARow.id, 'scanner', 'SCANNER', `scan_${tag.replace(/-/g, '_')}`),
      mkUser(tenantBRow.id, 'userb', 'USER'),
    ]);

    const gastroEvent = await prisma.event.create({
      data: {
        tenantId: tenantARow.id,
        producerId: gastroOwnerA.id,
        category: 'gastro',
        title: `Local E32 ${tag}`,
        startAt: new Date('2026-01-01T03:00:00.000Z'),
        status: 'APPROVED',
      },
    });

    const restrictedEvent = (category: 'event' | 'hotel') =>
      prisma.event.create({
        data: {
          tenantId: tenantARow.id,
          producerId: producerOwnerA.id,
          category,
          title: `Restringido ${category} E32 ${tag}`,
          startAt: new Date('2099-01-01T03:00:00.000Z'),
          status: 'APPROVED',
        },
      });
    const [restrictedEventRow, restrictedHotelRow] = [await restrictedEvent('event'), await restrictedEvent('hotel')];

    const gastroProfile = await prisma.gastroProfile.create({
      data: {
        tenantId: tenantARow.id,
        displayName: `Local E32 ${tag}`,
        city: 'Mar del Plata',
        province: 'Buenos Aires',
        address: 'Av. Colon 1000',
        status: 'ACTIVE',
        publicEventId: gastroEvent.id,
        createdByUserId: gastroOwnerA.id,
      },
    });

    await prisma.userGastroMembership.create({
      data: {
        tenantId: tenantARow.id,
        userId: gastroOwnerA.id,
        profileId: gastroProfile.id,
        status: 'ACTIVE',
      },
    });

    const sync = new GastroPublicEventSyncService(prisma);
    await sync.syncPublicEvent(gastroProfile, gastroOwnerA.id, undefined);
    const refreshedGastro = await prisma.gastroProfile.findUniqueOrThrow({
      where: { id: gastroProfile.id },
    });

    const discount = await prisma.gastroDiscount.create({
      data: {
        tenantId: tenantARow.id,
        eventId: refreshedGastro.publicEventId!,
        gastroProfileId: gastroProfile.id,
        code: `PROMO-${tag.toUpperCase()}`,
        qrToken: randomBytes(16).toString('hex'),
        displayTitle: '20% OFF E32',
        type: 'PERCENT',
        value: 20,
        status: 'ACTIVE',
        visibility: 'PUBLIC',
        validFrom: new Date('2026-01-01T03:00:00.000Z'),
        validTo: new Date('2099-12-31T23:59:59.000Z'),
        createdByOrigin: 'ADMIN',
        createdByUserId: gastroOwnerA.id,
      },
    });

    const scannerAccount = await prisma.scannerAccount.create({
      data: {
        tenantId: tenantARow.id,
        scannerUserId: scannerUserA.id,
        parentUserId: gastroOwnerA.id,
        parentProfileType: 'GASTRO',
        parentProfileId: gastroProfile.id,
        isActive: true,
      },
    });

    await fn(prisma, {
      tag,
      password,
      tenantA: tenantARow.id,
      tenantB: tenantBRow.id,
      users: {
        userA: { id: userA.id, email: userA.email! },
        adminA: { id: adminA.id, email: adminA.email! },
        adminBackupA: { id: adminBackupA.id, email: adminBackupA.email! },
        deletableUserA: { id: deletableUserA.id, email: deletableUserA.email! },
        gastroOwnerA: { id: gastroOwnerA.id, email: gastroOwnerA.email! },
        producerOwnerA: { id: producerOwnerA.id, email: producerOwnerA.email! },
        hotelOwnerA: { id: hotelOwnerA.id, email: hotelOwnerA.email! },
        referrerA: { id: referrerA.id, email: referrerA.email! },
        scannerA: {
          id: scannerUserA.id,
          email: scannerUserA.email!,
          username: scannerUserA.username!,
          scannerAccountId: scannerAccount.id,
        },
        userB: { id: userB.id, email: userB.email! },
      },
      restrictedEventIds: { event: restrictedEventRow.id, hotel: restrictedHotelRow.id },
      gastroProfileId: gastroProfile.id,
      gastroPublicEventId: refreshedGastro.publicEventId!,
      gastroDiscountId: discount.id,
    });
  } finally {
    const staleTenants = await prisma.tenant.findMany({
      where: { name: { startsWith: 'E32 Tenant ' } },
      select: { id: true },
    });
    const tIds = Array.from(new Set([tenantARow.id, tenantBRow.id, ...staleTenants.map((t) => t.id)]));
    await prisma.gastroDiscountValidation.deleteMany({
      where: { discount: { tenantId: { in: tIds } } },
    });
    await prisma.gastroDiscountClaim.deleteMany({ where: { tenantId: { in: tIds } } });
    await prisma.gastroDiscount.deleteMany({ where: { tenantId: { in: tIds } } });
    await prisma.scannerAccount.deleteMany({ where: { tenantId: { in: tIds } } });
    await prisma.userGastroMembership.deleteMany({ where: { tenantId: { in: tIds } } });
    await prisma.gastroProfile.updateMany({
      where: { tenantId: { in: tIds } },
      data: { publicEventId: null },
    });
    await prisma.event.deleteMany({ where: { tenantId: { in: tIds } } });
    await prisma.gastroProfile.deleteMany({ where: { tenantId: { in: tIds } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: tIds } } });
    await prisma.authSession.deleteMany({ where: { tenantId: { in: tIds } } });
    await prisma.user.deleteMany({ where: { tenantId: { in: tIds } } });
    await prisma.tenant.deleteMany({ where: { id: { in: tIds } } });
    await prisma.$disconnect();
  }
}
