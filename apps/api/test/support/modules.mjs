// Shared helper for e2e suites that switch modules off and on again.
//
// Why: a suite that disables a module must disable everything that depends on it first (Retail, Restaurant, POS,
// Accounting, ...) and must put every module back, also when an assertion fails half way. Hard-coded lists break as
// soon as another module is active in the test database, and a failure then leaves modules disabled for all the
// suites that run afterwards.
//
//   const mods = moduleToggler((method, path) => api(method, path, { token }));   // request() -> { status, data }
//   try {
//     const res = await mods.disableWithDependents('accounting');
//     ...assertions on the disabled module...
//   } finally {
//     await mods.restore();
//   }

export function moduleToggler(request) {
  const disabled = [];

  async function installedModules() {
    const res = await request('GET', '/modules');
    const list = Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
    return list.filter((m) => m.status === 'INSTALLED');
  }

  return {
    /** Modules switched off so far, in the order they were disabled. */
    get disabled() {
      return [...disabled];
    },

    /**
     * Disable `id` and, first, every installed module that depends on it (directly or not), dependents before
     * dependencies. Returns the response of the final disable of `id`.
     */
    async disableWithDependents(id) {
      const installed = await installedModules();
      const dependentsOf = (m) => installed.filter((x) => (x.dependencies ?? []).includes(m)).map((x) => x.id);
      const order = [];
      const visit = (m) => {
        for (const d of dependentsOf(m)) if (!order.includes(d)) visit(d);
        if (m !== id && !order.includes(m)) order.push(m);
      };
      visit(id);
      for (const m of order) {
        const res = await request('POST', `/modules/${m}/disable`);
        if (res.status === 200) disabled.push(m);
      }
      const res = await request('POST', `/modules/${id}/disable`);
      if (res.status === 200) disabled.push(id);
      return res;
    },

    /** Enable the modules disabled through this helper again, dependencies first. Never throws. */
    async restore() {
      for (const m of [...disabled].reverse()) {
        try {
          await request('POST', `/modules/${m}/enable`);
        } catch {
          // keep restoring the others
        }
      }
      disabled.length = 0;
    },
  };
}
