// RAZ — reads a supplier's purchase invoice from a photo or PDF with Claude and returns it as structured data.
// Only for a signed-in user who may record purchases. Needs the ANTHROPIC_API_KEY secret.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODEL = Deno.env.get("RAZ_INVOICE_MODEL") ?? "claude-sonnet-5-5";
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];

const schema = {
  type: "object",
  properties: {
    supplier_name: { type: "string", description: "Supplier / drug store (مذخر) name as printed, empty if not shown" },
    invoice_no: { type: "string", description: "Invoice number as printed, empty if not shown" },
    invoice_date: { type: "string", description: "Invoice date as YYYY-MM-DD, empty if not shown" },
    currency: { type: "string", enum: ["IQD", "USD"], description: "IQD unless prices are clearly in US dollars" },
    discount: { type: "number", description: "Discount on the whole invoice, 0 if none" },
    total: { type: "number", description: "Final invoice total as printed, 0 if not shown" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "Product name exactly as printed (trade name, usually Latin letters)" },
          generic_name: { type: "string", description: "Active ingredient if printed or obvious from the name, else empty" },
          strength: { type: "string", description: "Strength such as 500mg, 125mg/5ml; empty if not shown" },
          form: { type: "string", description: "Dosage form in Arabic if known: أقراص، كبسول، شراب، معلق، حقن، قطرة، مرهم، كريم، تحاميل، بخاخ… else empty" },
          unit: { type: "string", description: "Purchase unit, usually علبة (box/pack); also شريط or قطعة" },
          qty: { type: "number", description: "Quantity bought (paid units), not counting free bonus" },
          bonus: { type: "number", description: "Free bonus quantity (بونص / هدية / مجاني), 0 if none" },
          unit_price: { type: "number", description: "Purchase price for ONE unit before any invoice discount" },
          line_total: { type: "number", description: "Line total as printed, 0 if not shown" },
          batch_no: { type: "string", description: "Batch / lot number if printed, else empty" },
          expiry: { type: "string", description: "Expiry as YYYY-MM-DD (use the last day of the month when only month/year is printed), else empty" },
          unsure: { type: "boolean", description: "true when this line was hard to read and a person should double-check it" },
        },
        required: ["name", "qty", "unit_price"],
      },
    },
    notes: { type: "string", description: "Short note in Arabic about anything unclear on the invoice, else empty" },
  },
  required: ["items"],
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) return json({ error: "قراءة الفواتير غير مفعّلة بعد: أضف مفتاح Anthropic في إعدادات Supabase (Edge Functions → Secrets) باسم ANTHROPIC_API_KEY" }, 503);

    // who is calling, and may they record purchases?
    const auth = req.headers.get("Authorization") ?? "";
    const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } }, auth: { persistSession: false },
    });
    const { data: ok, error: capErr } = await user.rpc("has_cap", { c: "purchase" });
    if (capErr || !ok) return json({ error: "ليست لديك صلاحية المشتريات" }, 403);

    const body = await req.json();
    const data = String(body.data ?? "");
    const media = String(body.media_type ?? "");
    if (!TYPES.includes(media)) return json({ error: "الملف يجب أن يكون صورة (JPG أو PNG أو WEBP) أو PDF" }, 400);
    if (!data || data.length > 14_000_000) return json({ error: "الملف فارغ أو أكبر من 10 م.ب" }, 400);

    const source = { type: "base64", media_type: media, data };
    const part = media === "application/pdf" ? { type: "document", source } : { type: "image", source };
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 8000,
        tools: [{ name: "save_invoice", description: "Save the purchase invoice read from the document", input_schema: schema }],
        tool_choice: { type: "tool", name: "save_invoice" },
        messages: [{
          role: "user",
          content: [part, {
            type: "text",
            text: "This is a purchase invoice from a drug supplier (مذخر أدوية) to a pharmacy in Iraq. Read every product line exactly as printed and call save_invoice. " +
              "Prices are usually in Iraqi dinars. Keep product names in the original Latin spelling. Do not invent values: leave a field empty or 0 when it is not printed, and set unsure=true on any line you could not read clearly. " +
              "Bonus (بونص/هدية/مجاني) goes in bonus, not qty.",
          }],
        }],
      }),
    });
    const out = await r.json();
    if (!r.ok) return json({ error: "تعذّرت قراءة الفاتورة: " + (out?.error?.message ?? r.status) }, 502);
    const tool = (out.content ?? []).find((c: { type: string }) => c.type === "tool_use");
    if (!tool) return json({ error: "لم يتمكن النموذج من قراءة الفاتورة. جرّب صورة أوضح." }, 422);
    return json({ invoice: tool.input, usage: out.usage });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
