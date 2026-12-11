import { one, q } from "@/db";
import { ApiError, route, str } from "@/lib/api";
import { Contact, sendToContact } from "@/lib/messaging";

export const POST = route<{ id: string }>(async ({ params, body, user }) => {
  const text = str(body.text, 4000);
  if (!text) throw new ApiError(400, "Message khali hai.");
  const contact = await one<Contact>("SELECT * FROM contacts WHERE id = $1", [Number(params.id)]);
  if (!contact) throw new ApiError(404, "Chat nahi mili.");
  const res = await sendToContact(contact, { kind: "text", text }, { sentBy: user.name });
  if (!res.ok) throw new ApiError(400, res.error || "Message nahi gaya.");
  // A person has answered: the chat no longer waits for the team.
  await q("UPDATE contacts SET needs_human = FALSE, assigned_to = COALESCE(assigned_to, $2) WHERE id = $1", [contact.id, user.id]);
  return { ok: true };
}, "agent", { manager: true });
