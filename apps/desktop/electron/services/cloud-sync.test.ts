import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testDatabase } from '../../../api/tests/database';
import { LocalDatabase } from '../../../api/src/database/sqlite';
import { createSale } from '../../../api/src/modules/sales/service';
import { receiveStock, transferStock, branchStock } from '../../../api/src/modules/inventory/stock';
import { createCategory, saveProduct } from '../../../api/src/modules/catalog/service';
import type { Actor } from '@agripos/shared';
import { CloudSync } from './cloud-sync';
import { hashPassword } from '../../../api/src/services/passwords';
import { login } from '../../../api/src/services/accounts';
import { passwordAuthentication } from '../../../api/src/middleware/auth';
it('keeps normal login and role offline across restart, uploads once, downloads changes and preserves conflicts', async () => {
  const cloud = await testDatabase('postgres');
  const dir = mkdtempSync(join(tmpdir(), 'agripos-sync-'));
  let local = new LocalDatabase(join(dir, 'shop.sqlite'));
  const shop = randomUUID(),
    staff = randomUUID();
  try {
    await cloud.query('INSERT INTO shops(id,name) VALUES($1,$2)', [shop, 'Test shop']);
    await cloud.query(
      "INSERT INTO staff(id,shop_id,name,role,username,password_hash) VALUES($1,$2,'Cashier','cashier','cashier',$3)",
      [staff, shop, await hashPassword('same-password-123')],
    );
    let sync = new CloudSync(local, cloud);
    await sync.sync();
    expect(sync.initialized).toBe(true);
    expect(sync.lastError).toBeNull();
    await sync.setOffline(true);
    const originalTransaction = cloud.transaction;
    cloud.transaction = async () => {
      throw new Error('Offline mode must not contact cloud');
    };
    await sync.sync();
    expect(sync.lastError).toBeNull();
    expect(sync.offline).toBe(true);
    cloud.transaction = originalTransaction;
    await local.close();
    local = new LocalDatabase(join(dir, 'shop.sqlite'));
    sync = new CloudSync(local, cloud);
    expect(sync.offline).toBe(true);
    await sync.setOffline(false);
    const signed = await login(local, { username: 'cashier', password: 'same-password-123' });
    expect((await passwordAuthentication(local)(signed.token)).role).toBe('cashier');
    await expect(
      login(local, { username: 'cashier', password: 'wrong-password-123' }),
    ).rejects.toThrow('incorrect');
    await local.query('INSERT INTO categories(shop_id,name,kind) VALUES($1,$2,$3)', [
      shop,
      'Offline product category',
      'other',
    ]);
    expect(sync.pending).toBe(true);
    const image = Buffer.alloc(40, 1);
    await local.query('INSERT INTO image_objects(path,shop_id,bytes) VALUES($1,$2,$3)', [
      `${shop}/logo`,
      shop,
      image,
    ]);
    await local.close();
    local = new LocalDatabase(join(dir, 'shop.sqlite'));
    sync = new CloudSync(local, cloud);
    expect(sync.pending).toBe(true);
    expect((await passwordAuthentication(local)(signed.token)).role).toBe('cashier');
    let loseAcknowledgement = true;
    sync = new CloudSync(local, {
      ...cloud,
      transaction: async (fn) => {
        const result = await cloud.transaction(fn);
        if (loseAcknowledgement) {
          loseAcknowledgement = false;
          throw new Error('Lost acknowledgement after commit');
        }
        return result;
      },
    });
    await sync.sync();
    expect(sync.lastError).not.toBeNull();
    expect(sync.pending).toBe(true);
    await sync.sync();
    expect(sync.lastError).toBeNull();
    expect(sync.pending).toBe(false);
    expect(await cloud.query('SELECT name FROM categories')).toEqual([
      { name: 'Offline product category' },
    ]);
    await sync.sync();
    expect((await cloud.query('SELECT * FROM categories')).length).toBe(1);
    expect(
      Buffer.from(
        (await cloud.query<{ bytes: Buffer }>('SELECT bytes FROM image_objects'))[0]!.bytes,
      ),
    ).toEqual(image);
    await cloud.query("UPDATE staff SET role='manager' WHERE id=$1", [staff]);
    await sync.sync();
    expect((await passwordAuthentication(local)(signed.token)).role).toBe('manager');
    await cloud.query('UPDATE staff SET password_hash=$2 WHERE id=$1', [
      staff,
      await hashPassword('new-password-123'),
    ]);
    await sync.sync();
    await expect(passwordAuthentication(local)(signed.token)).rejects.toThrow('expired');
    await expect(
      login(local, { username: 'cashier', password: 'same-password-123' }),
    ).rejects.toThrow('incorrect');
    expect(
      (await login(local, { username: 'cashier', password: 'new-password-123' })).user.id,
    ).toBe(staff);
    await local.query("UPDATE shops SET name='Local edit' WHERE id=$1", [shop]);
    await cloud.query("UPDATE shops SET name='Cloud edit' WHERE id=$1", [shop]);
    await sync.sync();
    expect(sync.lastError).toContain('Changes exist');
    expect((await local.query('SELECT name FROM shops'))[0]?.name).toBe('Local edit');
    expect((await cloud.query('SELECT name FROM shops'))[0]?.name).toBe('Cloud edit');
  } finally {
    await local.close();
    await cloud.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

it('keeps local writes available during cloud delays and uploads them on the next retry', async () => {
  const cloud = await testDatabase('postgres');
  const dir = mkdtempSync(join(tmpdir(), 'agripos-live-sync-'));
  const local = new LocalDatabase(join(dir, 'shop.sqlite'));
  const sync = new CloudSync(local, cloud);
  const shop = randomUUID();
  try {
    await cloud.query('INSERT INTO shops(id,name) VALUES($1,$2)', [shop, 'Shop']);
    await sync.sync();
    const transaction = cloud.transaction;
    cloud.transaction = async () => {
      throw Object.assign(new Error('No network'), { code: 'ENOTFOUND' });
    };
    await local.query("UPDATE shops SET name='Offline edit' WHERE id=$1", [shop]);
    await sync.sync();
    expect(sync.pending).toBe(true);
    expect(sync.lastError).toContain('Cannot reach Neon');
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const entered = new Promise<void>((r) => {
      started = r;
    });
    cloud.transaction = async (fn) => {
      started();
      await gate;
      return transaction(fn);
    };
    const attempt = sync.sync();
    await entered;
    try {
      await Promise.race([
        local.query("UPDATE shops SET name='New sale period edit' WHERE id=$1", [shop]),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Cloud blocked local work')), 1000),
        ),
      ]);
    } finally {
      release();
      await attempt;
    }
    expect((await local.query('SELECT name FROM shops'))[0]?.name).toBe('New sale period edit');
    expect(sync.pending).toBe(true);
    cloud.transaction = transaction;
    await sync.sync();
    expect(sync.pending).toBe(false);
    expect(sync.lastError).toBeNull();
    expect((await cloud.query('SELECT name FROM shops'))[0]?.name).toBe('New sale period edit');
    await cloud.query("UPDATE shops SET name='Remote change' WHERE id=$1", [shop]);
    const secondGate = new Promise<void>((r) => {
      release = r;
    });
    const secondEntered = new Promise<void>((r) => {
      started = r;
    });
    cloud.transaction = async (fn) => {
      started();
      await secondGate;
      return transaction(fn);
    };
    const download = sync.sync();
    await secondEntered;
    try {
      await local.query("UPDATE shops SET name='New local work' WHERE id=$1", [shop]);
    } finally {
      release();
      await download;
    }
    expect(sync.lastError).toContain('Changes exist');
    expect((await local.query('SELECT name FROM shops'))[0]?.name).toBe('New local work');
    expect((await cloud.query('SELECT name FROM shops'))[0]?.name).toBe('Remote change');
  } finally {
    await local.close();
    await cloud.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

it('handles a dropped idle Neon socket after sleep without crashing the desktop process', async () => {
  const cloud = await testDatabase('postgres');
  const dir = mkdtempSync(join(tmpdir(), 'agripos-sleep-sync-'));
  const local = new LocalDatabase(join(dir, 'shop.sqlite'));
  let reportIdleError: ((error: unknown) => void) | undefined;
  const syncedCloud = {
    ...cloud,
    onUnexpectedError: (handler: (error: unknown) => void) => {
      reportIdleError = handler;
      return () => {
        reportIdleError = undefined;
      };
    },
  };
  const sync = new CloudSync(local, syncedCloud);
  try {
    reportIdleError?.(Object.assign(new Error('socket reset after sleep'), { code: 'ECONNRESET' }));
    expect(sync.lastError).toContain('Cannot reach Neon');
    await sync.close();
    expect(reportIdleError).toBeUndefined();
  } finally {
    await local.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('reconciles concurrent offline sales at Kuruwita and Parakaduwa after an idempotent stock transfer', async () => {
  const cloud = await testDatabase('postgres'),
    k = new LocalDatabase(':memory:'),
    p = new LocalDatabase(':memory:');
  const ks = new CloudSync(k, cloud),
    ps = new CloudSync(p, cloud);
  const owner: Actor = {
    id: randomUUID(),
    shopId: randomUUID(),
    name: 'Owner',
    role: 'administrator',
    branch: 'Kuruwita',
  };
  const other: Actor = { ...owner, branch: 'Parakaduwa' };
  try {
    await cloud.query("INSERT INTO shops(id,name) VALUES($1,'Branch fixture')", [owner.shopId]);
    await cloud.query(
      "INSERT INTO staff(id,shop_id,name,role) VALUES($1,$2,'Owner','administrator')",
      [owner.id, owner.shopId],
    );
    const category = await createCategory(cloud, owner, { name: 'Tools', kind: 'other' });
    const product = await saveProduct(cloud, owner, {
      name: 'Hoe',
      sku: 'HOE',
      categoryId: category!.id,
      sellingPrice: 100,
      purchasePrice: 50,
    });
    const batch = await receiveStock(cloud, owner, {
      operationId: randomUUID(),
      productId: product.id,
      quantity: 10000,
      batchNumber: 'original',
    });
    await ks.sync();
    await ps.sync();
    const move = {
      operationId: randomUUID(),
      batchId: batch.id,
      destination: 'Parakaduwa',
      quantity: 4000,
    };
    await expect(transferStock(k, other, move)).rejects.toThrow();
    await expect(transferStock(k, owner, { ...move, quantity: 11000 })).rejects.toThrow();
    expect(await transferStock(k, owner, move)).toEqual(await transferStock(k, owner, move));
    await ks.sync();
    await ps.sync();
    const sale = () => ({
      operationId: randomUUID(),
      terminalId: randomUUID(),
      lines: [{ productId: product.id, quantity: 1000 }],
      payments: [{ method: 'cash', amount: 100 }],
      cashTendered: 100,
    });
    await ks.setOffline(true);
    await ps.setOffline(true);
    const kur = await createSale(k, owner, sale()),
      para = await createSale(p, other, sale());
    expect(para.invoiceNumber).not.toBe(kur.invoiceNumber);
    await ks.setOffline(false);
    await ps.setOffline(false);
    await ks.sync();
    await ps.sync();
    expect([ks.lastError, ps.lastError]).toEqual([null, null]);
    for (const db of [k, p, cloud]) {
      expect((await branchStock(db, owner))[0]).toMatchObject({ kuruwita: 5000, parakaduwa: 3000 });
      expect(await db.query('SELECT id FROM sales')).toHaveLength(2);
    }
  } finally {
    await k.close();
    await p.close();
    await cloud.close();
  }
});
