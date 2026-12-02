import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { isDryRun } from "@/lib/whatsapp";
import Shell from "@/components/Shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  return <Shell user={user} dryRun={isDryRun()}>{children}</Shell>;
}
