import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { registerJobsRecruitmentRoutes } from '../src/jobs-recruitment-routes.js';
import { registerMarketplaceManagementRoutes } from '../src/marketplace-management-routes.js';

const config = {
  jwtSecret: 'phase14-test-secret-key',
  jwtIssuer: 'konnectx-test',
  jwtAudience: 'konnectx-app',
  corsOrigins: [],
  uploadUrlTtlSeconds: 300,
  maxUploadBytes: 25000000,
  moderation: { requireReviewTypes: [] },
  marketplace: {},
  email: { provider: 'console' },
  b2: {},
};

function createRouteCaller(pool) {
  const handlers = new Map();
  const router = {};
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    router[method] = (path, ...callbacks) => {
      for (const candidate of Array.isArray(path) ? path : [path]) {
        handlers.set(`${method.toUpperCase()} ${candidate}`, callbacks);
      }
    };
  }
  const authenticate = (req, res, next) => {
    if (!req.auth?.userId) return res.status(401).json({ code: 'unauthorized' });
    return next();
  };
  registerMarketplaceManagementRoutes(router, { pool, authenticate, config });

  return async (method, path, req = {}) => {
    const callbacks = handlers.get(`${method.toUpperCase()} ${path}`);
    assert.ok(callbacks, `Expected route ${method.toUpperCase()} ${path}`);
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    const request = { params: {}, query: {}, body: {}, ...req };
    let index = 0;
    const runNext = async (error) => {
      if (error) throw error;
      index += 1;
      if (index < callbacks.length) {
        await callbacks[index](request, res, runNext);
      }
    };
    await callbacks[0](request, res, runNext);
    return res;
  };
}

function createInteractionPool() {
  const writes = [];
  const queries = [];
  let enquiryStatus = 'open';
  let applicantRoles = ['customer'];
  const pool = {
    writes,
    queries,
    setApplicantRoles(roles) {
      applicantRoles = roles;
    },
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      queries.push({ sql: normalized, params });

      if (normalized.startsWith('SELECT role FROM user_roles')) {
        if (normalized.includes("role IN ('customer', 'professional')")) {
          return [[applicantRoles
            .filter((role) => ['customer', 'professional'].includes(role))
            .map((role) => ({ role }))]];
        }
        return [[{ role: 'customer' }]];
      }
      if (/^SELECT (s\.provider_user_id|p\.seller_user_id|j\.employer_user_id|p\.client_user_id|owner_user_id|pp\.user_id|bp\.user_id) AS owner_id/.test(normalized)) {
        if (params[0] === 'missing-listing') return [[]];
        return [[{ owner_id: 'owner-from-listing' }]];
      }
      if (normalized.startsWith('INSERT IGNORE INTO favorites')) {
        writes.push({ sql: normalized, params });
        return [{ affectedRows: 1 }];
      }
      if (normalized.startsWith('SELECT CASE f.listing_type')) {
        return [[
          {
            type: 'service',
            id: 'service-id',
            listingId: 'service-id',
            title: 'Published service',
            listingStatus: 'published',
            isAvailable: 1,
          },
          {
            type: 'product',
            id: 'removed-product',
            listingId: null,
            title: null,
            listingStatus: null,
            isAvailable: 0,
          },
        ]];
      }
      if (normalized.startsWith('SELECT COUNT(*) AS total FROM favorites')) {
        return [[{ total: 2 }]];
      }
      if (normalized.startsWith('INSERT INTO enquiries')) {
        writes.push({ sql: normalized, params });
        return [{ affectedRows: 1 }];
      }
      if (normalized.startsWith('SELECT e.id, CASE e.listing_type')) {
        return [[{
          id: 'enquiry-id',
          listingType: 'service',
          listingId: 'service-id',
          listingTitle: 'Published service',
          listingAvailable: 1,
          message: 'Please contact me.',
          contactPreference: 'in_app',
          status: 'open',
          createdAt: '2026-11-28 10:00:00',
          updatedAt: '2026-11-28 10:00:00',
        }]];
      }
      if (normalized.startsWith('SELECT COUNT(*) AS total FROM enquiries')) {
        return [[{ total: 1 }]];
      }
      if (normalized.startsWith('SELECT status FROM enquiries')) {
        if (params[1] !== 'owner-1') return [[]];
        return [[{ status: enquiryStatus }]];
      }
      if (normalized.startsWith('UPDATE enquiries SET status')) {
        enquiryStatus = params[0];
        writes.push({ sql: normalized, params });
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected Phase 14 SQL: ${normalized}`);
    },
    async getConnection() {
      return {
        async query(sql, params = []) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (/^SELECT (s\.provider_user_id|p\.seller_user_id|j\.employer_user_id|p\.client_user_id|owner_user_id|pp\.user_id|bp\.user_id) AS owner_id/.test(normalized)) {
            return params[0] === 'missing-listing' ? [[]] : [[{ owner_id: 'owner-from-listing' }]];
          }
          if (normalized.startsWith('SELECT sender_user_id, status FROM enquiries')) {
            if (params[1] !== 'owner-1') return [[]];
            return [[{ sender_user_id: 'customer-1', status: enquiryStatus }]];
          }
          if (normalized.startsWith('INSERT INTO enquiries')) {
            writes.push({ sql: normalized, params });
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('UPDATE enquiries SET status')) {
            enquiryStatus = params[0];
            writes.push({ sql: normalized, params });
            return [{ affectedRows: 1 }];
          }
          if (normalized.startsWith('INSERT INTO notifications')) return [{ affectedRows: 1 }];
          if (normalized.startsWith('SELECT email_enabled, push_enabled')) return [[]];
          throw new Error(`Unexpected Phase 14 transaction SQL: ${normalized}`);
        },
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
  return pool;
}

test('Phase 14 favorites accept all six marketplace types and use authenticated identity', async () => {
  const pool = createInteractionPool();
  const call = createRouteCaller(pool);
  const targets = [
    ['service', 'service-1'],
    ['product', 'product-1'],
    ['professional', 'professional-1'],
    ['job', 'job-1'],
    ['project', 'project-1'],
    ['business', 'business-1'],
  ];

  for (const [type, id] of targets) {
    const response = await call('POST', '/marketplace/favorites', {
      auth: { userId: 'customer-1' },
      body: { type, id, userId: 'attacker-id' },
    });
    assert.equal(response.statusCode, 201);
  }

  assert.deepEqual(pool.writes.map(({ params }) => params), targets.map(([type, id]) => [
    'customer-1',
    type,
    id,
  ]));
  assert.ok(pool.writes.every(({ sql }) => sql.includes('INSERT IGNORE')));
});

test('Phase 14 favorite and enquiry aliases persist canonical database listing types', async () => {
  const pool = createInteractionPool();
  const call = createRouteCaller(pool);

  const favorite = await call('POST', '/marketplace/favorites', {
    auth: { userId: 'customer-1' },
    body: { type: 'professional_profile', id: 'professional-1' },
  });
  assert.equal(favorite.statusCode, 201);
  assert.equal(favorite.body.type, 'professional');
  assert.deepEqual(pool.writes[0].params, ['customer-1', 'professional', 'professional-1']);

  const enquiry = await call('POST', '/marketplace/enquiries', {
    auth: { userId: 'customer-1' },
    body: { type: 'freelance_project', id: 'project-1', message: 'Interested' },
  });
  assert.equal(enquiry.statusCode, 201);
  assert.equal(enquiry.body.enquiry.type, 'project');
  assert.deepEqual(pool.writes[1].params.slice(1, 4), ['customer-1', 'project', 'project-1']);
});

test('Phase 14 favorite listing is paginated and marks removed content unavailable', async () => {
  const pool = createInteractionPool();
  const call = createRouteCaller(pool);
  const response = await call('GET', '/marketplace/favorites', {
    auth: { userId: 'customer-1' },
    query: { page: '1', limit: '1' },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.favorites[0].isAvailable, true);
  assert.equal(response.body.favorites[1].isAvailable, false);
  assert.equal(response.body.favorites[1].title, 'Saved item');
  assert.equal(response.body.pagination.total, 2);
  assert.equal(pool.queries[0].params[0], 'customer-1');
});

test('Phase 14 enquiries route only to published listing owners and keep identity server-derived', async () => {
  const pool = createInteractionPool();
  const call = createRouteCaller(pool);
  const targets = ['service', 'product', 'professional', 'business'];
  for (const type of targets) {
    const response = await call('POST', '/marketplace/enquiries', {
      auth: { userId: 'customer-1' },
      body: {
        type,
        id: `${type}-1`,
        message: 'Please contact me.',
        contactPreference: 'email',
        senderUserId: 'spoofed-sender',
        ownerUserId: 'spoofed-owner',
      },
    });
    assert.equal(response.statusCode, 201);
    assert.equal(response.body.enquiry.contactPreference, 'email');
  }
  assert.deepEqual(pool.writes.map(({ params }) => params.slice(1)), targets.map((type) => [
    'customer-1',
    type,
    `${type}-1`,
    'owner-from-listing',
    'Please contact me.',
    'email',
  ]));

  const unavailable = await call('POST', '/marketplace/enquiries', {
    auth: { userId: 'customer-1' },
    body: { type: 'service', id: 'missing-listing', message: 'Hi' },
  });
  assert.equal(unavailable.statusCode, 404);
});

test('Phase 14 job application submission derives applicant identity and rejects duplicates', async () => {
  const writes = [];
  let duplicate = false;
  let applicantRoles = ['customer'];
  let lockedJobStatus = 'published';
  const job = {
    id: 'job-1',
    employer_user_id: 'employer-1',
    status: 'published',
    is_active: 1,
    listing_status: 'published',
    listing_is_public: 1,
    listing_visibility: 'public',
    listing_moderation_status: 'approved',
    application_method: 'in_app',
    deadline: null,
  };
  const runQuery = async (sql, params = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    writes.push({ sql: normalized, params });
    if (normalized.startsWith('SELECT j.*, ml.status AS listing_status')) {
      return [[{ ...job, status: lockedJobStatus }]];
    }
    if (normalized.startsWith('INSERT INTO applications')) return [{ affectedRows: 1 }];
    if (normalized.startsWith('INSERT INTO application_status_history')) return [{ affectedRows: 1 }];
    if (normalized.startsWith('INSERT INTO notifications')) return [{ affectedRows: 1 }];
    if (normalized.startsWith('SELECT email_enabled, push_enabled')) return [[]];
    if (normalized.startsWith('SELECT email_enabled, push_enabled')) return [[]];
    throw new Error(`Unexpected Phase 14 transaction SQL: ${normalized}`);
  };
  const pool = {
    writes,
    setApplicantRoles(roles) {
      applicantRoles = roles;
    },
    setLockedJobStatus(status) {
      lockedJobStatus = status;
    },
    async query(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT j.*, ml.status AS listing_status')) return [[{ ...job }]];
      if (normalized.startsWith('SELECT id FROM applications')) {
        return [duplicate ? [{ id: 'existing-application' }] : []];
      }
      if (normalized.startsWith('SELECT role FROM user_roles')) {
        return [applicantRoles
          .filter((role) => ['customer', 'professional'].includes(role))
          .map((role) => ({ role }))];
      }
      throw new Error(`Unexpected Phase 14 query SQL: ${normalized}`);
    },
    async getConnection() {
      return {
        query: runQuery,
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
  const handlers = new Map();
  const router = {};
  for (const method of ['get', 'post', 'put', 'patch']) {
    router[method] = (path, ...callbacks) => handlers.set(`${method.toUpperCase()} ${path}`, callbacks);
  }
  registerJobsRecruitmentRoutes(router, { pool, config, authenticate: (req, res, next) => next() });
  const applyRoute = handlers.get('POST /marketplace/jobs/:id/apply');
  const callApply = async () => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    await applyRoute[applyRoute.length - 1]({
      auth: { userId: 'applicant-1' },
      params: { id: 'job-1' },
      body: { coverNote: 'Interested', applicantUserId: 'spoofed-applicant' },
    }, res, (error) => { if (error) throw error; });
    return res;
  };

  pool.setLockedJobStatus('closed');
  const closedDuringSubmission = await callApply();
  assert.equal(closedDuringSubmission.statusCode, 409);
  assert.equal(closedDuringSubmission.body.code, 'job_not_accepting_applications');

  pool.setLockedJobStatus('published');
  const submitted = await callApply();
  assert.equal(submitted.statusCode, 201);
  const applicationInsert = writes.find(({ sql }) => sql.startsWith('INSERT INTO applications'));
  assert.equal(applicationInsert.params[2], 'applicant-1');

  pool.setApplicantRoles(['hiring']);
  const ineligible = await callApply();
  assert.equal(ineligible.statusCode, 403);
  assert.equal(ineligible.body.code, 'ineligible_applicant_role');

  pool.setApplicantRoles(['customer']);
  duplicate = true;
  const repeated = await callApply();
  assert.equal(repeated.statusCode, 409);
  assert.equal(repeated.body.code, 'duplicate_application');
});

test('job discovery applies category and subcategory filters to both count and results', async () => {
  const queries = [];
  const pool = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      queries.push({ sql: normalized, params });
      if (normalized.startsWith('SELECT COUNT(*) AS total FROM jobs j')) return [[{ total: 0 }]];
      if (normalized.startsWith('SELECT j.*, u.name AS employer_name')) return [[]];
      throw new Error(`Unexpected job discovery SQL: ${normalized}`);
    },
  };
  const handlers = new Map();
  const router = {};
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    router[method] = (path, ...callbacks) => handlers.set(`${method.toUpperCase()} ${path}`, callbacks);
  }
  registerJobsRecruitmentRoutes(router, { pool, config, authenticate: (req, res, next) => next() });
  const listRoute = handlers.get('GET /marketplace/jobs');
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await listRoute[0]({
    query: { categoryId: 'job-category', subcategoryId: 'job-subcategory' },
  }, response, (error) => { if (error) throw error; });

  assert.equal(response.statusCode, 200);
  assert.match(queries[0].sql, /j\.category_id = \?/);
  assert.match(queries[0].sql, /j\.subcategory_id = \?/);
  assert.deepEqual(queries[0].params, ['job-category', 'job-subcategory']);
  assert.deepEqual(queries[1].params.slice(0, 2), ['job-category', 'job-subcategory']);
});

test('Phase 14 inbox pagination omits customer and owner identifiers and scopes to authenticated owner', async () => {
  const pool = createInteractionPool();
  const call = createRouteCaller(pool);
  const response = await call('GET', '/marketplace/enquiries', {
    auth: { userId: 'owner-1' },
    query: { view: 'received', page: '1', limit: '10' },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.enquiries[0].listingTitle, 'Published service');
  assert.equal(response.body.enquiries[0].contactPreference, 'in_app');
  assert.equal('senderUserId' in response.body.enquiries[0], false);
  assert.equal('ownerUserId' in response.body.enquiries[0], false);
  assert.equal(pool.queries[0].params[0], 'owner-1');
});

test('Phase 14 enquiry status changes require ownership and cannot reopen closed enquiries', async () => {
  const pool = createInteractionPool();
  const call = createRouteCaller(pool);

  const denied = await call('PATCH', '/marketplace/enquiries/:id', {
    auth: { userId: 'not-owner' },
    params: { id: 'enquiry-id' },
    body: { status: 'replied' },
  });
  assert.equal(denied.statusCode, 404);

  const replied = await call('PATCH', '/marketplace/enquiries/:id', {
    auth: { userId: 'owner-1' },
    params: { id: 'enquiry-id' },
    body: { status: 'replied' },
  });
  assert.equal(replied.statusCode, 200);
  assert.equal(replied.body.status, 'replied');

  await call('PATCH', '/marketplace/enquiries/:id', {
    auth: { userId: 'owner-1' },
    params: { id: 'enquiry-id' },
    body: { status: 'closed' },
  });
  const reopened = await call('PATCH', '/marketplace/enquiries/:id', {
    auth: { userId: 'owner-1' },
    params: { id: 'enquiry-id' },
    body: { status: 'open' },
  });
  assert.equal(reopened.statusCode, 409);
});

test('Phase 14 enquiry endpoint rate limits repeated requests before authentication', async (t) => {
  const app = createApp({ pool: { async query() { throw new Error('Unexpected database call.'); } }, config });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/marketplace/enquiries`;
  const statuses = [];

  for (let index = 0; index < 11; index += 1) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    statuses.push(response.status);
  }

  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.equal(statuses[10], 429);
});

test('Phase 14 protected routes reject unauthenticated requests', async (t) => {
  const app = createApp({ pool: { async query() { throw new Error('Unexpected database call.'); } }, config });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/marketplace/favorites`);
  assert.equal(response.status, 401);
});
