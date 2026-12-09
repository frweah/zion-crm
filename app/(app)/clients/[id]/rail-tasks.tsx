"use client";

import { TaskTick } from "../../tasks/task-actions";
import { today } from "@/lib/constants";
import type { TaskRow } from "./tasks-tab";

/**
 * The client's tasks, in the rail (client record brief, item 3).
 *
 * They were a card at the top of Overview, which put them on one section of
 * six and cost the width of the page to say four words and a date. In the
 * rail they are beside every section, where the rest of what is true of this
 * client already is.
 *
 * Open only, because a list that shows the finished ones is a list of what
 * has been done rather than of what is left. The heading carries the count,
 * and the ones that are finished are a press away rather than gone.
 */
export function RailTasks({ tasks }: { tasks: TaskRow[] }) {
  const open = tasks.filter((t) => t.status === "Open");
  const done = tasks.filter((t) => t.status !== "Open");

  return (
    <div className="rail-tasks no-print">
      <h3 className="rail-head">
        Tasks
        <span className="muted">{open.length} open</span>
      </h3>

      {open.length === 0 ? (
        <p className="muted">Nothing open for this client</p>
      ) : (
        <ul>
          {open.map((t) => (
            <li key={t.id}>
              <TaskTick taskId={t.id} title={t.title} done={false} />
              <span className={"rail-task-when" + (t.due && t.due < today() ? " late" : "")}>
                {t.due ? `Due ${t.due}` : "No date"}
                {t.assigned_name ? ` · ${t.assigned_name}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}

      {done.length > 0 && (
        <details>
          <summary>All tasks ({tasks.length})</summary>
          <ul>
            {done.map((t) => (
              <li key={t.id}>
                <TaskTick taskId={t.id} title={t.title} done />
                <span className="rail-task-when">
                  {t.done_at ? `Done ${t.done_at}` : "Done"}
                  {t.assigned_name ? ` · ${t.assigned_name}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
