// A small in-memory stand-in for the parts of supabase-js that services/dataset.js uses: the catalog table,
// the two database functions (same rules as the SQL in server/supabase/migrations, which sql.test.js checks
// against real Postgres), and the file bucket. It lets the catalog service's logic run without Supabase.

const error = (fields) => ({ data: null, error: fields });

/** Mirrors scamshield_save_dataset_source and scamshield_attach_dataset_file. */
function runFunction(state, name, args) {
  const find = (id) => state.docs.find((doc) => doc.id === id);
  const stamp = (doc, changes) => Object.assign(doc, changes, { revision: doc.revision + 1, updated_at: new Date().toISOString() });

  if (name === 'scamshield_save_dataset_source') {
    const { p_id: id, p_expected_revision: revision, p_metadata: m } = args;
    if (id === null) {
      if (m.source_key && state.docs.some((doc) => doc.source_key === m.source_key)) {
        return error({ code: '23505', message: 'duplicate key value violates unique constraint' });
      }
      const doc = {
        id: state.nextId++, title: m.title, source_url: m.source_url ?? '', category: m.category ?? '', description: m.description ?? '',
        enabled: m.enabled ?? true, revision: 1, file_version: 0, storage_path: null, original_filename: null, file_size: null, sha256: null,
        source_type: m.source_type ?? 'file', source_key: m.source_key ?? null, processed_at: null, chunk_count: 0, process_error: null,
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      };
      state.docs.push(doc);
      return { data: { ...doc }, error: null };
    }
    const doc = find(id);
    if (!doc) return error({ code: 'PT404', message: 'Document not found' });
    if (doc.revision !== revision) return error({ code: 'PT409', message: 'Document changed' });
    stamp(doc, { title: m.title, source_url: m.source_url ?? '', category: m.category ?? '', description: m.description ?? '', enabled: m.enabled ?? true });
    return { data: { ...doc }, error: null };
  }

  if (name === 'scamshield_attach_dataset_file') {
    const { p_id: id, p_expected_revision: revision, p_file: f } = args;
    const doc = find(id);
    if (!doc) return error({ code: 'PT404', message: 'Document not found' });
    if (doc.revision !== revision) return error({ code: 'PT409', message: 'Document changed' });
    stamp(doc, {
      storage_path: f.storage_path, original_filename: f.original_filename, file_size: f.file_size, sha256: f.sha256, file_version: doc.file_version + 1,
    });
    return { data: { ...doc }, error: null };
  }
  return error({ code: 'PGRST202', message: `no function ${name}` });
}

function tableQuery(state, table) {
  if (table !== 'scamshield_dataset_documents') throw new Error(`fakeSupabase: unexpected table ${table}`);
  const filters = [];
  let action = 'select';
  let patch;
  let sort = [];
  let window;
  let selected = false; // update() returns rows only when .select() is chained, as in supabase-js

  const run = () => {
    if (state.failNext?.table === table) {
      const failure = state.failNext;
      state.failNext = null;
      return error(failure.error);
    }
    const matches = state.docs.filter((doc) => filters.every((test) => test(doc)));
    if (action === 'update') {
      for (const doc of matches) Object.assign(doc, patch);
      return { data: selected ? matches.map((doc) => ({ ...doc })) : null, error: null };
    }
    if (action === 'delete') {
      state.docs = state.docs.filter((doc) => !matches.includes(doc));
      return { data: null, error: null };
    }
    let rows = [...matches];
    for (const { column, ascending } of [...sort].reverse()) {
      rows.sort((a, b) => (a[column] > b[column] ? 1 : a[column] < b[column] ? -1 : 0) * (ascending ? 1 : -1));
    }
    if (window) rows = rows.slice(window[0], window[1] + 1);
    return { data: rows.map((row) => ({ ...row })), error: null };
  };

  let single = false;
  const builder = {
    select: () => ((selected = true), builder),
    eq: (column, value) => (filters.push((doc) => doc[column] === value), builder),
    not: (column, operator, value) => (operator === 'is' && value === null && filters.push((doc) => doc[column] != null), builder),
    order: (column, { ascending = true } = {}) => (sort.push({ column, ascending }), builder),
    range: (from, to) => ((window = [from, to]), builder),
    maybeSingle: () => ((single = true), builder),
    update: (changes) => ((action = 'update'), (patch = changes), builder),
    delete: () => ((action = 'delete'), builder),
    then: (resolve, reject) => {
      const result = run();
      if (single && result.data) result.data = result.data[0] ?? null;
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return builder;
}

function bucketApi(state, bucketName) {
  const objects = () => state.objects;
  const key = (objectPath) => `${bucketName}/${decodeURIComponent(objectPath)}`;
  return {
    async upload(objectPath, bytes, options = {}) {
      state.uploads.push({ objectPath: decodeURIComponent(objectPath), contentType: options.contentType });
      if (state.failNext?.upload) {
        const failure = state.failNext.upload;
        state.failNext = null;
        return error(failure);
      }
      if (objects().has(key(objectPath)) && !options.upsert) return error({ status: 409, message: 'The resource already exists' });
      objects().set(key(objectPath), Buffer.from(bytes));
      return { data: { path: objectPath }, error: null };
    },
    async download(objectPath) {
      const bytes = objects().get(key(objectPath));
      if (!bytes) return error({ status: 404, message: 'Object not found' });
      return { data: { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }, error: null };
    },
    async remove(paths) {
      for (const objectPath of paths) objects().delete(key(objectPath));
      return { data: paths, error: null };
    },
    async list(prefix = '') {
      const base = `${bucketName}/${prefix ? `${prefix}/` : ''}`;
      const entries = new Map();
      for (const full of objects().keys()) {
        if (!full.startsWith(base)) continue;
        const [first, ...rest] = full.slice(base.length).split('/');
        // A folder has no id; a file does, as in Supabase Storage.
        entries.set(first, rest.length ? { name: first, id: null } : { name: first, id: `id-${first}` });
      }
      return { data: [...entries.values()], error: null };
    },
  };
}

/** @returns an object with the supabase-js surface the catalog uses, plus `state` for assertions and set-up */
export function fakeSupabase() {
  const state = { docs: [], nextId: 1, objects: new Map(), uploads: [], failNext: null };
  return {
    state,
    from: (table) => tableQuery(state, table),
    rpc: async (name, args) => runFunction(state, name, args),
    storage: { from: (bucketName) => bucketApi(state, bucketName) },
  };
}
