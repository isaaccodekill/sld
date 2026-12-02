const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup() {
  const tables = { reports: [], report_sections: [] };
  let state;
  let failure;
  function load(file) {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports, require(name) {
      if (name === './report-headings') return load('lib/report-headings.ts');
      if (name === '@/lib/mock') return { reports: [] };
      if (name === 'react') return {
        useState: initial => [initial, value => { state = value; }],
        useEffect: effect => effect(),
      };
      if (name === '@/lib/supabase/client') return { createClient: () => ({ from(table) {
        let result = tables[table];
        const query = {
          upsert(input) {
            const rows = Array.isArray(input) ? input : [{ id: input.id || 'report-1', ...input }];
            if (failure && table === 'report_sections') return Promise.resolve({ error: failure });
            for (const row of rows) {
              const index = tables[table].findIndex(old => table === 'reports' ? old.id === row.id : old.report_id === row.report_id && old.section_key === row.section_key);
              if (index < 0) tables[table].push(row); else tables[table][index] = row;
            }
            result = rows;
            return query;
          },
          update(input) { Object.assign(tables[table][0], input); return query; },
          select() { return query; }, order() { return query; }, in() { return query; }, eq() { return query; },
          single() { result = result[0]; return query; },
          then(resolve, reject) { return Promise.resolve({ data: result, error: null }).then(resolve, reject); },
        };
        return query;
      } }) };
      throw Error(name);
    } });
    return exports;
  }
  return { api: load('lib/admin-data.ts'), tables, state: () => state, fail: error => { failure = error; } };
}

test('edited content and headings survive save, reload, update, and a second reload', async () => {
  const { api, tables, state } = setup();
  const input = { clientId: 'test-client', title: 'Review', windowStart: '2026-01-01', windowEnd: '2026-02-01', occasion: '', sections: {
    opening: 'First line\nSecond line', focus: 'Edited area\nNew area', noticing: 'Progress', home: 'Activity', nextSteps: 'Next', focusHeading: 'Our goals', openingHeading: '',
  } };
  const id = await api.saveReportDraft(input);
  api.useReports(); await new Promise(setImmediate);
  assert.equal(state()[0].sections.headings.focusHeading, 'Our goals');
  assert.equal(state()[0].sections.headings.openingHeading, '');
  assert.equal(state()[0].sections.headings.homeHeading, 'Ideas for home');
  assert.equal(state()[0].sections.note, input.sections.opening);
  assert.deepEqual(Array.from(state()[0].sections.workingOn), ['Edited area', 'New area']);
  await api.updateProgressReport({ ...input, id, sections: { ...input.sections, focus: '', focusHeading: 'Revised goals' } });
  api.useReports(); await new Promise(setImmediate);
  assert.equal(state()[0].sections.workingOn.length, 0);
  assert.equal(state()[0].sections.headings.focusHeading, 'Revised goals');
  await api.saveReportDraft({ ...input, id });
  assert.equal(tables.reports.length, 1, 'resaving the same draft does not create another report');
});

test('section write errors reject the save instead of reporting success', async () => {
  const { api, fail } = setup();
  fail(new Error('Section write failed'));
  await assert.rejects(api.saveReportDraft({ clientId: 'test', title: 'Review', windowStart: '2026-01-01', windowEnd: '2026-02-01', occasion: '', sections: { focus: 'Edited' } }), /Section write failed/);
});
