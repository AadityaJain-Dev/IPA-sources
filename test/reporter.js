// The test reporter of `npm test` and `npm run test:all`: each failure in full, then one line of totals. Passing tests
// and their output print nothing, so a run costs little to read.
import { inspect } from 'node:util';

export default async function* quietReporter(source) {
  const totals = {};
  for await (const { type, data } of source) {
    if (type === 'test:fail') {
      const error = data.details?.error;
      // A suite or a test fails when one of its subtests does: that subtest is printed already.
      if (data.details?.type === 'suite' || error?.failureType === 'subtestsFailed') continue;
      const where = data.file ? ` (${data.file}${data.line ? `:${data.line}` : ''})` : '';
      // Node's own frames say nothing about the test.
      const nodeFrame = (line) => /^\s+at .*(\(node:|at node:)/.test(line);
      const text = inspect(error?.cause ?? error, { depth: 4 })
        .split('\n')
        .flatMap((line) => (!nodeFrame(line) ? [line] : line.endsWith(' {') ? ['{'] : []))
        .join('\n');
      yield `✖ ${data.name}${where}\n${text}\n\n`;
    } else if (type === 'test:diagnostic' && data.nesting === 0) {
      const [key, value] = String(data.message).split(' ');
      if (value !== undefined) totals[key] = Number(value);
    }
  }
  const seconds = Math.round((totals.duration_ms ?? 0) / 1000);
  const extra = ['cancelled', 'skipped', 'todo'].filter((key) => totals[key]).map((key) => `, ${totals[key]} ${key}`).join('');
  yield `${totals.pass ?? 0} pass, ${totals.fail ?? 0} fail${extra}, ${seconds} s\n`;
}
