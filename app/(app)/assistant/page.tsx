import { requireStaff } from "@/lib/session";
import { PageHead } from "../page-head";
import AssistantView from "./assistant-view";

export default async function AssistantPage() {
  await requireStaff();
  return (
    <>
      <PageHead title="Assistant" />
      <AssistantView />
    </>
  );
}
