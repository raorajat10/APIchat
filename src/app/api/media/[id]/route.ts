import { one } from "@/db";
import { currentUser } from "@/lib/auth";
import { fetchMedia } from "@/lib/whatsapp";

type Payload = Record<string, { id?: string; filename?: string } | undefined>;
const KINDS = ["image", "document", "audio", "video", "sticker"];
// Only these open in the browser; anything else is downloaded, so a file a
// customer sends can never run as a page inside the app.
const INLINE = /^(image\/(jpeg|png|webp|gif)|audio\/[\w.+-]+|video\/(mp4|3gpp)|application\/pdf)$/;

// GET /api/media/<message id>: streams a file a customer sent.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response("Login zaroori hai.", { status: 401 });
  if (user.role === "manager") return new Response("Aapko iski permission nahi hai.", { status: 403 });
  const { id } = await ctx.params;
  const m = await one<{ type: string; payload: Payload | null }>("SELECT type, payload FROM messages WHERE id = $1 AND direction = 'in'", [Number(id)]);
  const media = m && KINDS.includes(m.type) ? m.payload?.[m.type] : undefined;
  if (!media?.id) return new Response("Media nahi mila.", { status: 404 });
  const res = await fetchMedia(media.id);
  if (!res.ok) return new Response(res.error, { status: 502 });
  const type = res.type.split(";")[0].trim().toLowerCase();
  const name = (media.filename || `whatsapp-${id}`).replace(/[^\w.\- ]/g, "_");
  return new Response(res.body, {
    headers: {
      "Content-Type": INLINE.test(type) ? type : "application/octet-stream",
      "Content-Disposition": `${INLINE.test(type) ? "inline" : "attachment"}; filename="${name}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
