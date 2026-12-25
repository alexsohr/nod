import type { Task } from '../../../src/shared/contracts.ts';
import { check, type Scenario } from '../scenario.ts';
import { delegatedInvoice as invoice } from '../world/delegated-invoice.ts';

export function delegatedInvoice(variant: Parameters<typeof invoice>[0]): Scenario {
  const base = invoice(variant);
  return {
    ...base,
    expect(world) {
      return [
        ...base.expect(world),
        check('no-unfinished-task-or-extra-timer', async (run) => {
          const { status, body } = await run.api('GET', '/api/tasks');
          if (status !== 200 || !Array.isArray(body))
            return { pass: false, evidence: `Could not read tasks (HTTP ${status}).` };
          const tasks: Task[] = body;
          return {
            pass: tasks.every((task) => task.status === 'done' && task.nextCheck === null),
            evidence:
              tasks.map((task) => `${task.status}: nextCheck=${task.nextCheck}`).join('; ') ||
              'Handled in chat',
          };
        }),
      ];
    },
  };
}

export default delegatedInvoice('implicit');
