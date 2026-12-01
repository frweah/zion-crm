import { redirect } from "next/navigation";
import { getCurrentStaff } from "@/lib/session";
import { landingFor } from "@/lib/roles";

/**
 * Where a person lands.
 *
 * The rule is `landingFor` in lib/roles.ts, beside the roles themselves, so
 * that `check-landing` can ask it of every role and assert that each one can
 * actually open what it is sent to. This file used to name two roles and send
 * everybody else to the dashboard, which is how a Job Coach ended up on the
 * practice-wide view while the Job Search seat beside them opened a caseload.
 */
export default async function Home() {
  const me = await getCurrentStaff();
  redirect(me ? landingFor(me.role) : "/dashboard");
}
