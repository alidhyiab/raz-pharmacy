// RAZ — staff accounts. Login is by username; each user gets an internal address <username>@raz.pharmacy.
// bootstrap: creates the OWNER, only while the pharmacy has no users at all.
// create / set_password: only for a signed-in user with the "users" capability.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const ROLES = ["owner", "pharmacist", "storekeeper", "cashier"];
const OWNER_CAPS = ["users"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json();
    const username = String(body.username ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const email = (u: string) => `${u}@raz.pharmacy`;

    async function createUser(role: string) {
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) return json({ error: "اسم المستخدم: 3 إلى 30 حرفاً إنجليزياً أو أرقاماً" }, 400);
      if (password.length < 8) return json({ error: "كلمة المرور 8 أحرف على الأقل" }, 400);
      if (!ROLES.includes(role)) return json({ error: "دور غير معروف" }, 400);
      const { data: exists } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
      if (exists) return json({ error: "اسم المستخدم مستعمل" }, 400);
      const { data, error } = await admin.auth.admin.createUser({ email: email(username), password, email_confirm: true });
      if (error || !data.user) return json({ error: error?.message ?? "تعذّر إنشاء المستخدم" }, 400);
      const { error: pe } = await admin.from("profiles").insert({
        id: data.user.id, username, role, display_name: String(body.display_name ?? "").slice(0, 80),
      });
      if (pe) {
        await admin.auth.admin.deleteUser(data.user.id);
        return json({ error: pe.message }, 400);
      }
      return json({ ok: true, id: data.user.id, username });
    }

    if (body.action === "bootstrap") {
      const { count } = await admin.from("profiles").select("id", { count: "exact", head: true });
      if (count && count > 0) return json({ error: "الحساب الرئيسي موجود مسبقاً؛ سجّل الدخول" }, 400);
      return await createUser("owner");
    }

    // everything else needs a signed-in user who may manage users
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: who } = await admin.auth.getUser(token);
    if (!who?.user) return json({ error: "سجّل الدخول أولاً" }, 401);
    const { data: me } = await admin.from("profiles").select("role, extra_caps, denied_caps, is_active")
      .eq("id", who.user.id).maybeSingle();
    const can = !!me && me.is_active && (me.role === "owner" || (me.extra_caps ?? []).some((c: string) => OWNER_CAPS.includes(c)))
      && !(me.denied_caps ?? []).includes("users");
    if (!can) return json({ error: "ليست لديك صلاحية إدارة المستخدمين" }, 403);

    if (body.action === "create") return await createUser(String(body.role ?? "cashier"));
    if (body.action === "set_password") {
      if (password.length < 8) return json({ error: "كلمة المرور 8 أحرف على الأقل" }, 400);
      const { error } = await admin.auth.admin.updateUserById(String(body.user_id), { password });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    return json({ error: "إجراء غير معروف" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
