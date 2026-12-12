export function createHttp(api, timeoutMs) {
  async function req(path, { method = 'GET', token, body, headers = {} } = {}) {
    if (process.env.SMOKE_DEBUG === '1') {
      console.error(`[smoke] ${method} ${path}`);
    }
    const requestHeaders = { 'content-type': 'application/json', ...headers };
    if (token) requestHeaders.authorization = `Bearer ${token}`;
    const res = await fetch(`${api}${path}`, {
      method,
      headers: requestHeaders,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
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

  async function reqPaged(path, opts = {}) {
    if (process.env.SMOKE_DEBUG === '1') {
      console.error(`[smoke] ${opts.method ?? 'GET'} ${path}`);
    }
    const requestHeaders = {
      'content-type': 'application/json',
      ...(opts.headers ?? {}),
    };
    if (opts.token) {
      requestHeaders.authorization = `Bearer ${opts.token}`;
    }
    const res = await fetch(`${api}${path}`, {
      method: opts.method ?? 'GET',
      headers: requestHeaders,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let json;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    if (!res.ok) {
      const err = new Error(`${opts.method ?? 'GET'} ${path} -> ${res.status}`);
      err.status = res.status;
      err.body = json;
      throw err;
    }
    return { items: json?.data ?? [], meta: json?.meta ?? null };
  }

  return { req, reqPaged };
}

export function apiErrorMessage(error) {
  const bodyMsg = error?.body?.message;
  if (typeof bodyMsg === 'string' && bodyMsg.trim()) return bodyMsg;
  if (Array.isArray(bodyMsg) && bodyMsg.length) return bodyMsg.join('; ');
  return String(error?.message || '');
}
