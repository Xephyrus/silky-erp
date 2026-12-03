const API = 'http://localhost:3333/api/v1';

async function req(path, { method = 'GET', token, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json?.data ?? json;
}

const results = [];

try {
  const unauth = await fetch(`${API}/items`);
  results.push({ step: 'unauth-items', status: unauth.status, ok: unauth.status === 401 });

  const login = await req('/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@silky.local',
      password: 'admin123456',
      tenantSlug: 'demo',
    },
  });
  const token = login.accessToken;
  results.push({
    step: 'login',
    ok: Boolean(token),
    tenantId: login.user?.tenantId,
  });

  const me = await req('/auth/me', { token });
  results.push({ step: 'me', ok: me.email === 'admin@silky.local' });

  const item = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `SKU-${Date.now()}`, name: 'Smoke Yarn', unit: 'kg' },
  });
  results.push({ step: 'create-item', ok: Boolean(item.id), id: item.id });

  const warehouses = await req('/warehouses', { token });
  const warehouse = warehouses.find((w) => w.code === 'MAIN') ?? warehouses[0];
  results.push({ step: 'warehouse', ok: Boolean(warehouse?.id), id: warehouse?.id });

  const vendor = await req('/vendors', {
    method: 'POST',
    token,
    body: { code: `V-${Date.now()}`, name: 'Smoke Vendor' },
  });
  const customer = await req('/customers', {
    method: 'POST',
    token,
    body: { code: `C-${Date.now()}`, name: 'Smoke Customer' },
  });

  const po = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 10, unitPrice: 12.5 }],
    },
  });
  results.push({ step: 'create-po', ok: po.status === 'SUBMITTED', id: po.id });

  const received = await req(`/purchase-orders/${po.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'receive-po',
    ok: received.status === 'RECEIVED',
    status: received.status,
  });

  const stockAfterReceive = await req('/stock-levels', { token });
  const level = stockAfterReceive.find(
    (row) => row.itemId === item.id && row.warehouseId === warehouse.id,
  );
  results.push({
    step: 'stock-after-receive',
    ok: Number(level?.quantity) === 10,
    quantity: level?.quantity,
  });

  const so = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 4, unitPrice: 20 }],
    },
  });
  results.push({ step: 'create-so', ok: so.status === 'CONFIRMED', id: so.id });

  const shipped = await req(`/sales-orders/${so.id}/ship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'ship-so',
    ok: shipped.status === 'SHIPPED',
    status: shipped.status,
  });

  const stockAfterShip = await req('/stock-levels', { token });
  const level2 = stockAfterShip.find(
    (row) => row.itemId === item.id && row.warehouseId === warehouse.id,
  );
  results.push({
    step: 'stock-after-ship',
    ok: Number(level2?.quantity) === 6,
    quantity: level2?.quantity,
  });

  let overshipBlocked = false;
  try {
    const so2 = await req('/sales-orders', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        lines: [{ itemId: item.id, quantity: 100, unitPrice: 1 }],
      },
    });
    await req(`/sales-orders/${so2.id}/ship`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    overshipBlocked = error.status === 409 || error.status === 400;
    results.push({
      step: 'insufficient-stock',
      ok: overshipBlocked,
      status: error.status,
      code: error.body?.code,
    });
  }

  const allOk = results.every((row) => row.ok);
  console.log(JSON.stringify({ ok: allOk, results }, null, 2));
  process.exit(allOk ? 0 : 1);
} catch (error) {
  console.log(
    JSON.stringify(
      {
        ok: false,
        error: error.message,
        status: error.status,
        body: error.body,
        results,
      },
      null,
      2,
    ),
  );
  process.exit(1);
}
