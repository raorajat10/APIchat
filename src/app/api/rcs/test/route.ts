import { ApiError, route, str } from "@/lib/api";
import { sendRcsTest } from "@/lib/rcs";

// "Test bhejo": one RCS message to one number with one template. Admin only.
// Works while RCS for campaigns is off. The answer is shown without secrets.
export const POST = route(async ({ body, user }) => {
  try {
    return await sendRcsTest({ to: str(body.to, 20), template: str(body.template, 120), name: str(body.name, 40), by: user.name });
  } catch (e) {
    throw new ApiError(400, e instanceof Error ? e.message : String(e));
  }
}, "admin");
