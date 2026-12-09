/**
 * What a task looks like to the client's record.
 *
 * The shape only. The row that drew one, and the Tasks tab it was drawn on,
 * are gone: the tab was merged into Overview in the September consolidation
 * and nothing had rendered it since, and the row it left behind was the last
 * thing drawing a task's actions outside `tasks/task-actions.tsx`. A client's
 * tasks are in the rail now (client record brief, item 4), as a box to tick
 * from that one control.
 *
 * The type stays here because half the record imports it from here, and
 * moving it would be a rename across six files to say the same thing.
 */
export type TaskRow = {
  id: string;
  title: string;
  due: string | null;
  status: string;
  done_at: string | null;
  assigned_name: string;
  system_generated: boolean;
};
