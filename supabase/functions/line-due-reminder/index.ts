// =====================================================================
//  LINE แจ้งเตือนยอดใกล้ครบกำหนดชำระ — Supabase Edge Function
//  ชื่อฟังก์ชัน: line-due-reminder
//
//  ทำ 3 อย่าง:
//   1) ถูกเรียกจาก pg_cron ทุกเช้า  -> ส่งสรุปเข้า LINE (ต้องมี header x-cron-secret)
//   2) ถูกเรียกจากปุ่มในเว็บแอป     -> ส่งทันที (ต้องล็อกอินอยู่)
//   3) เป็น Webhook ของ LINE OA    -> พิมพ์ "รายงาน" บอทจะส่งสรุปกลับมาทันที
//                                    พิมพ์ "เว็บ" บอทจะส่งปุ่มเปิดหน้าเว็บหลัก (ต้องตั้ง APP_URL)
//                                    พิมพ์ "คำสั่ง" บอทจะบอกคำสั่งทั้งหมด
//                                    พิมพ์ "id" บอทจะตอบ ID ของแชต/กลุ่มกลับมา
//   4) ลงทะเบียนตั๋วด้วย AI       -> ส่งรูปการ์ดยืนยัน/บิล/ลายมือ ในกลุ่มที่มีบอท หรือแชตส่วนตัวกับบอท
//                                    บอทสร้างร่างบิล -> พิมพ์ราคา -> กดบันทึก (ต้องสร้างตารางจาก setup_ai_register.sql)
//
//  รูปแบบข้อความที่ส่ง:
//   📝 ข้อความสั้น   = หัวข้อ + จำนวนรายการแต่ละประเภท
//   🟥 การ์ดสีแดง   = เลยกำหนดแล้วยังไม่จ่าย
//   🟨 การ์ดสีเหลือง = ครบกำหนดวันนี้
//   🟧 การ์ดสีส้ม   = ใกล้ครบกำหนด (ภายใน REMIND_DAYS วัน)
//   ส่งทุกวัน แม้ไม่มีรายการ
//
//  Secrets ที่ต้องตั้งใน Supabase (Edge Functions > Secrets):
//   LINE_CHANNEL_ACCESS_TOKEN   (จำเป็น)
//   LINE_TO                     (จำเป็น) User ID ของผู้ดูแล (คั่นด้วย , ได้หลายคน)
//                               หรือใส่ all = ส่งให้ทุกคนที่เป็นเพื่อนบอท (ไม่แนะนำ)
//   JOIN_PASSWORD               (ไม่บังคับ) รหัสลับ คนที่พิมพ์ "/password รหัส" จะได้รับแจ้งเตือนด้วย
//                               ต้องสร้างตาราง line_subscribers ก่อน (ไฟล์ setup_subscribers.sql)
//   CRON_SECRET                 (จำเป็น) รหัสลับอะไรก็ได้ ใช้ให้ cron เรียก
//   LINE_CHANNEL_SECRET         (ไม่บังคับ) ใช้กับ webhook (คำสั่ง / แจ้งเตือนเพื่อนใหม่)
//   LINE_ADMIN                  (ไม่บังคับ) User ID ผู้ดูแล ที่จะได้รับแจ้งเมื่อมีคนแปลกหน้าเพิ่มบอท
//                               ถ้าไม่ใส่ จะใช้ ID แรกใน LINE_TO
//   TABLE_NAME                  (ไม่บังคับ) ค่าเริ่มต้น fertilizer-app
//   REMIND_DAYS                 (ไม่บังคับ) แจ้งล่วงหน้ากี่วัน ค่าเริ่มต้น 3
//   INCLUDE_OVERDUE             (ไม่บังคับ) แจ้งรายการเลยกำหนดด้วยไหม ค่าเริ่มต้น true
//   SEND_WHEN_EMPTY             (ไม่บังคับ) ส่งแม้ไม่มีรายการ ค่าเริ่มต้น false
//                               = ส่งเฉพาะวันที่มีบิล ใกล้ครบ/ครบวันนี้/เลยกำหนด/รอใส่ราคา วันอื่นเงียบ
//   APP_URL                     (ไม่บังคับ) ลิงก์เว็บแอป (https://...) จะมีปุ่ม "เปิดแอป" ในการ์ด
//
//  สำหรับลงทะเบียนด้วย AI:
//   AI_PROVIDER                 typhoon (ค่าเริ่มต้น, ฟรี) | claude | gemini
//   TYPHOON_API_KEY             key จาก playground.opentyphoon.ai
//   AI_FALLBACK                 (ไม่บังคับ) ตัวสำรองเมื่อตัวหลักใช้ไม่ได้ เช่น claude
//   ANTHROPIC_API_KEY / GEMINI_API_KEY   (ใส่เฉพาะเจ้าที่ใช้)
//   OWN_SHOP_NAMES              ชื่อร้านเราเอง ค่าเริ่มต้น ทรัพย์สินการเกษตร (คั่นด้วย , ได้หลายชื่อ)
//   DEFAULT_CREDIT_DAYS         วันเครดิตของร้านใหม่ ค่าเริ่มต้น 30
//   GROUP_MODE                  อ่านรูปในกลุ่มเอง ค่าเริ่มต้น true (กลุ่มต้องลงทะเบียน /password ก่อน)
//   GROUP_TEXT_ORDERS           อ่านข้อความออเดอร์ที่พิมพ์ในกลุ่มด้วย ค่าเริ่มต้น true
//   CONFIRMERS                  ชื่อ LINE (หรือ User ID) คนที่กด "ยืนยัน ส่งให้ตรวจ" ได้ คั่นด้วย ,
//   CHECKERS                    ชื่อ LINE (หรือ User ID) คนที่กด "ตรวจผ่าน เข้าระบบ" ได้ คั่นด้วย ,
//                               ชื่อจะผูกกับบัญชีแรกที่ใช้ชื่อนั้น (กันคนตั้งชื่อเลียนแบบ) ดู/ลบได้ในตาราง line_role_bindings
//   KNOWN_BRANDS                ยี่ห้อหลัก ค่าเริ่มต้น เจียไต๋,หัววัว,เรือใบ,ศักดิ์สยาม,กระต่าย,รถเกษตร
//   BRAND_PREFIXES              ตัวย่อแบบขึ้นต้น ค่าเริ่มต้น ox=หัววัว
//   BRAND_KEYWORDS              ชื่อเล่นของยี่ห้อ เช่น เรือใบ:เรือใบ|เรือ;นกปากห่าง:นกปากห่าง|นก
// =====================================================================

import { createClient } from "npm:@supabase/supabase-js@2";

const env = (key: string, fallback = "") => (Deno.env.get(key) ?? fallback).trim();

const SUPABASE_URL = env("SUPABASE_URL");
const SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
const LINE_TOKEN = env("LINE_CHANNEL_ACCESS_TOKEN");
const LINE_SECRET = env("LINE_CHANNEL_SECRET");
const LINE_TO = env("LINE_TO").split(",").map((s) => s.trim()).filter(Boolean);
const CRON_SECRET = env("CRON_SECRET");
const TABLE_NAME = env("TABLE_NAME", "fertilizer-app");
const REMIND_DAYS = Math.max(0, Number(env("REMIND_DAYS", "3")) || 3);
const INCLUDE_OVERDUE = env("INCLUDE_OVERDUE", "true").toLowerCase() !== "false";
const SEND_WHEN_EMPTY = env("SEND_WHEN_EMPTY", "false").toLowerCase() === "true";
const APP_URL = env("APP_URL");
const JOIN_PASSWORD = env("JOIN_PASSWORD");
const SUBSCRIBER_TABLE = "line_subscribers";
const MAX_WRONG_ATTEMPTS = 5;
const LINE_ADMIN = env("LINE_ADMIN").split(",").map((s) => s.trim()).filter(Boolean);
const TZ = "Asia/Bangkok";

// สีการ์ด
const COLOR = {
  red: "#D93025",
  redSoft: "#FDECEA",
  yellow: "#F9C80E",
  yellowSoft: "#FFF8DC",
  orange: "#F28C28",
  orangeSoft: "#FFF0E0",
  ink: "#2E2013",
  muted: "#8B7462",
};

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });

// ---------------------------------------------------------------------
//  วันที่ตามเวลาไทยจริง
// ---------------------------------------------------------------------
function todayInBangkok(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date()); // YYYY-MM-DD
}

function diffDays(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

function thaiDate(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  return d.toLocaleDateString("th-TH", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
}

function baht(value: unknown): string {
  return Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function tonsText(tons: number): string {
  return tons.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

// ให้ตรงกับ normalizePaymentStatus() ในหน้าเว็บ
function isPending(record: Record<string, unknown>): boolean {
  const raw = record.payment_status ?? record.status ?? "pending";
  return String(raw || "pending").trim().toLowerCase() !== "paid";
}

function totalTons(record: Record<string, unknown>): number {
  const products = Array.isArray(record.products) ? record.products : [];
  return products.reduce((sum: number, p: any) => sum + (Number(p?.qty) || 0), 0);
}

// ---------------------------------------------------------------------
//  ดึงบิลที่ยังไม่ชำระทั้งหมด แล้วแยกกลุ่ม
// ---------------------------------------------------------------------
type Bill = {
  id: unknown;
  shop: string;
  plate: string;
  total: number;
  tons: number;
  due: string | null;
  daysLeft: number | null;
  noPrice: boolean;   // มีรายการที่ยังไม่ใส่ราคา (ลงจาก LINE แบบกด "ข้าม")
  billDate: string | null;
};

// บิลที่ยังไม่มีราคา: มีสินค้ารายการไหนราคา 0 หรือยอดรวม 0
function hasNoPrice(r: any): boolean {
  const products = Array.isArray(r.products) ? r.products : [];
  // ราคาต่ำกว่า 1,000 บาท/ตัน (เช่น ใส่ 1 ไว้ก่อน) = ยังไม่มีราคาจริง
  return Number(r.total || 0) <= 0 || products.some((p: any) => !(Number(p?.price) >= 1000));
}

type Report = {
  overdue: Bill[];   // เลยกำหนด ยังไม่จ่าย   -> การ์ดแดง
  today: Bill[];     // ครบกำหนดวันนี้        -> การ์ดเหลือง
  upcoming: Bill[];  // ภายใน REMIND_DAYS วัน -> ข้อความ
  pending: Bill[];   // บิลค้างชำระทั้งหมด
  noPrice: Bill[];   // บิลที่ยังไม่ใส่ราคา -> การ์ดเน้นพิเศษ
  next: Bill | null; // บิลถัดไปหลังช่วงแจ้งเตือน
};

async function buildReport(today: string): Promise<Report> {
  const { data, error } = await admin.from(TABLE_NAME).select("*");
  if (error) throw new Error(`อ่านข้อมูลจาก Supabase ไม่สำเร็จ: ${error.message}`);

  const pending: Bill[] = (data ?? []).filter(isPending).map((r: any) => {
    const dueRaw = r.due_date ? String(r.due_date).slice(0, 10) : null;
    const days = dueRaw ? diffDays(today, dueRaw) : null;
    const valid = days !== null && !Number.isNaN(days);
    return {
      id: r.id,
      shop: String(r.shop_name || "").trim() || "ไม่ระบุชื่อร้าน",
      plate: String(r.plate || "").trim(),
      total: Number(r.total || 0),
      tons: totalTons(r),
      due: valid ? dueRaw : null,
      daysLeft: valid ? days : null,
      noPrice: hasNoPrice(r),
      billDate: r.bill_date ? String(r.bill_date).slice(0, 10) : null,
    };
  });

  const withDue = pending
    .filter((b) => b.daysLeft !== null)
    .sort((a, b) => (a.daysLeft! - b.daysLeft!) || a.shop.localeCompare(b.shop, "th"));

  return {
    overdue: INCLUDE_OVERDUE ? withDue.filter((b) => b.daysLeft! < 0) : [],
    today: withDue.filter((b) => b.daysLeft === 0),
    upcoming: withDue.filter((b) => b.daysLeft! > 0 && b.daysLeft! <= REMIND_DAYS),
    pending,
    noPrice: pending.filter((b) => b.noPrice).sort((a, b) => (a.billDate ?? "").localeCompare(b.billDate ?? "")),
    next: withDue.find((b) => b.daysLeft! > REMIND_DAYS) ?? null,
  };
}

// ---------------------------------------------------------------------
//  การ์ด (Flex Message) สำหรับ เลยกำหนด / ครบกำหนดวันนี้
// ---------------------------------------------------------------------
function infoRow(label: string, value: string, opts: { color?: string; bold?: boolean; size?: string } = {}) {
  return {
    type: "box",
    layout: "baseline",
    spacing: "sm",
    contents: [
      { type: "text", text: label, size: "sm", color: COLOR.muted, flex: 3 },
      {
        type: "text",
        text: value || "-",
        size: opts.size ?? "sm",
        color: opts.color ?? COLOR.ink,
        weight: opts.bold ? "bold" : "regular",
        flex: 5,
        align: "end",
        wrap: true,
      },
    ],
  };
}

type CardKind = "overdue" | "today" | "upcoming";

const CARD_STYLE: Record<CardKind, { head: string; headText: string; soft: string; button: "primary" | "secondary" }> = {
  overdue: { head: COLOR.red, headText: "#FFFFFF", soft: COLOR.redSoft, button: "primary" },
  today: { head: COLOR.yellow, headText: COLOR.ink, soft: COLOR.yellowSoft, button: "secondary" },
  upcoming: { head: COLOR.orange, headText: "#FFFFFF", soft: COLOR.orangeSoft, button: "primary" },
};

function billBubble(b: Bill, kind: CardKind) {
  const isOverdue = kind === "overdue";
  const style = CARD_STYLE[kind];
  const headColor = style.head;
  const headText = style.headText;
  const soft = style.soft;
  const title = kind === "overdue"
    ? `⚠️ เลยกำหนดชำระ ${Math.abs(b.daysLeft!)} วัน`
    : kind === "today"
    ? "🔔 ครบกำหนดชำระวันนี้"
    : `⏰ ใกล้ครบกำหนด อีก ${b.daysLeft} วัน`;
  const subtitle = kind === "overdue"
    ? "ยังไม่ได้รับชำระ กรุณาติดตาม"
    : kind === "today"
    ? "กรุณาติดตามการชำระภายในวันนี้"
    : "เตรียมติดตามการชำระล่วงหน้า";

  const body: unknown[] = [
    { type: "text", text: b.shop, weight: "bold", size: "lg", color: COLOR.ink, wrap: true },
  ];
  if (b.plate) body.push({ type: "text", text: b.plate, size: "sm", color: COLOR.muted, wrap: true });
  body.push(
    { type: "separator", margin: "md" },
    {
      type: "box",
      layout: "vertical",
      margin: "md",
      spacing: "sm",
      contents: [
        b.noPrice ? noPriceBanner(b.total) : infoRow(isOverdue ? "ยอดค้าง" : "ยอดชำระ", `${baht(b.total)} บาท`, {
          color: isOverdue ? COLOR.red : COLOR.ink,
          bold: true,
          size: "md",
        }),
        infoRow("ครบกำหนด", thaiDate(b.due!)),
        ...(b.tons ? [infoRow("จำนวน", `${tonsText(b.tons)} ตัน`)] : []),
      ],
    },
  );

  const bubble: Record<string, unknown> = {
    type: "bubble",
    size: "kilo",
    header: {
      type: "box",
      layout: "vertical",
      backgroundColor: headColor,
      paddingAll: "14px",
      contents: [
        { type: "text", text: title, weight: "bold", size: "md", color: headText, wrap: true },
        { type: "text", text: subtitle, size: "xs", color: headText, wrap: true, margin: "xs" },
      ],
    },
    body: { type: "box", layout: "vertical", backgroundColor: soft, paddingAll: "14px", contents: body },
  };

  if (/^https:\/\//i.test(APP_URL)) {
    bubble.footer = {
      type: "box",
      layout: "vertical",
      backgroundColor: soft,
      paddingAll: "10px",
      contents: [{
        type: "button",
        style: style.button,
        color: headColor,
        height: "sm",
        action: { type: "uri", label: "เปิดแอป", uri: APP_URL },
      }],
    };
  }
  return bubble;
}

// ป้ายใหญ่ "รอใส่ราคา" แทนยอดเงิน
const NO_PRICE_COLOR = "#E8590C";
// ขอบเขตที่สมเหตุสมผล: จำนวนตันต่อรายการ / ราคาต่อตัน
const MAX_TONS = Number(env("MAX_TONS", "300")) || 300;
const MIN_PRICE = 1000;
const MAX_PRICE = 200000;
function noPriceBanner(partialTotal: number) {
  return {
    type: "box", layout: "vertical", backgroundColor: NO_PRICE_COLOR, cornerRadius: "10px", paddingAll: "10px",
    contents: [
      { type: "text", text: "⏳ รอใส่ราคา", weight: "bold", size: "xl", color: "#FFFFFF", align: "center" },
      { type: "text", text: partialTotal > 0 ? `ยอดที่มีราคาแล้ว ${baht(partialTotal)} บาท · ใส่ราคาที่เหลือในเว็บ` : "ยังไม่รู้ยอดเงิน · ใส่ราคาในเว็บ", size: "xs", color: "#FFFFFF", align: "center", wrap: true, margin: "xs" },
    ],
  };
}

// การ์ดรวม: บิลทั้งหมดที่ยังไม่ใส่ราคา (เน้นให้เห็นชัด)
function noPriceBubble(list: Bill[]) {
  const shown = list.slice(0, 15);
  const rows = shown.map((b) => ({
    type: "box", layout: "baseline", spacing: "sm", margin: "sm",
    contents: [
      { type: "text", text: b.shop, size: "md", weight: "bold", color: COLOR.ink, flex: 5, wrap: true },
      { type: "text", text: b.billDate ? `บิล ${thaiDate(b.billDate).replace(/ \d{4}$/, "")}` : "-", size: "xs", color: COLOR.muted, flex: 3, align: "end" },
    ],
  }));
  const bubble: Record<string, unknown> = {
    type: "bubble", size: "kilo",
    header: {
      type: "box", layout: "vertical", backgroundColor: NO_PRICE_COLOR, paddingAll: "16px",
      contents: [
        { type: "text", text: "⏳ รอใส่ราคา", weight: "bold", size: "xxl", color: "#FFFFFF" },
        { type: "text", text: `${list.length} บิล ยังไม่มีราคา · ยอดค้างยังไม่ครบ`, size: "sm", color: "#FFFFFF", wrap: true, margin: "xs", weight: "bold" },
      ],
    },
    body: {
      type: "box", layout: "vertical", backgroundColor: "#FFF0E6", paddingAll: "14px",
      contents: [
        ...rows,
        ...(list.length > shown.length ? [smallText(`และอีก ${list.length - shown.length} บิล`, COLOR.muted, { margin: "md" })] : []),
        smallText("เปิดเว็บ > กดบิล > แก้ไข > ใส่ราคา", NO_PRICE_COLOR, { margin: "md", weight: "bold" }),
      ],
    },
  };
  if (/^https:\/\//i.test(APP_URL)) {
    bubble.footer = {
      type: "box", layout: "vertical", backgroundColor: "#FFF0E6", paddingAll: "10px",
      contents: [{ type: "button", style: "primary", color: NO_PRICE_COLOR, height: "sm", action: { type: "uri", label: "เปิดเว็บใส่ราคา", uri: APP_URL } }],
    };
  }
  return bubble;
}

function cardMessages(report: Report): unknown[] {
  const bubbles = [
    ...(report.noPrice.length ? [noPriceBubble(report.noPrice)] : []),
    ...report.overdue.map((b) => billBubble(b, "overdue")),
    ...report.today.map((b) => billBubble(b, "today")),
    ...report.upcoming.map((b) => billBubble(b, "upcoming")),
  ];
  if (!bubbles.length) return [];

  const parts: string[] = [];
  if (report.noPrice.length) parts.push(`⏳ รอใส่ราคา ${report.noPrice.length} บิล`);
  if (report.overdue.length) parts.push(`⚠️ เลยกำหนด ${report.overdue.length} รายการ`);
  if (report.today.length) parts.push(`🔔 ครบกำหนดวันนี้ ${report.today.length} รายการ`);
  if (report.upcoming.length) parts.push(`⏰ ใกล้ครบกำหนด ${report.upcoming.length} รายการ`);
  const altText = parts.join(" · ").slice(0, 390);

  // carousel ใส่การ์ดได้สูงสุด 12 ใบ -> แบ่งชุด
  const messages: unknown[] = [];
  for (let i = 0; i < bubbles.length; i += 12) {
    const chunk = bubbles.slice(i, i + 12);
    messages.push({
      type: "flex",
      altText,
      contents: chunk.length === 1 ? chunk[0] : { type: "carousel", contents: chunk },
    });
  }
  return messages;
}

// ---------------------------------------------------------------------
//  ข้อความสั้น + ลำดับการส่ง
// ---------------------------------------------------------------------
// ข้อความสั้น: หัวข้อ + จำนวนรายการ (รายละเอียดอยู่ในการ์ด)
function textMessages(report: Report, today: string): string[] {
  const header = `🔔 แจ้งเตือนยอดชำระ\nประจำวันที่ ${thaiDate(today)}`;
  const parts: string[] = [];
  if (report.overdue.length) parts.push(`🟥 เลยกำหนด ${report.overdue.length} รายการ`);
  if (report.today.length) parts.push(`🟨 ครบกำหนดวันนี้ ${report.today.length} รายการ`);
  if (report.upcoming.length) parts.push(`🟧 ใกล้ครบกำหนด (ภายใน ${REMIND_DAYS} วัน) ${report.upcoming.length} รายการ`);
  if (report.noPrice.length) parts.push(`\n⏳⏳ รอใส่ราคา ${report.noPrice.length} บิล ⏳⏳\n${report.noPrice.slice(0, 8).map((b) => `   • ${b.shop}`).join("\n")}${report.noPrice.length > 8 ? `\n   • และอีก ${report.noPrice.length - 8} บิล` : ""}`);

  if (!parts.length) {
    return [`${header}\n\n✅ วันนี้ไม่มีรายการที่ใกล้ครบกำหนด${INCLUDE_OVERDUE ? " หรือเลยกำหนด" : ""}`];
  }
  return [`${header}\n\n${parts.join("\n")}\n(ดูรายละเอียดในการ์ดด้านล่าง 👇)`];
}

// ลำดับการส่ง: ข้อความสรุปก่อน แล้วตามด้วยการ์ด (การ์ดจะอยู่ล่างสุดของแชต เห็นชัดสุด)
function buildMessages(report: Report, today: string): unknown[] {
  return [
    ...textMessages(report, today).map((text) => ({ type: "text", text })),
    ...cardMessages(report),
  ];
}

// ---------------------------------------------------------------------
//  LINE Messaging API
// ---------------------------------------------------------------------
async function linePost(path: string, body: unknown) {
  const res = await fetch(`https://api.line.me/v2/bot/message/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${LINE_TOKEN}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`LINE ${path} ${res.status}: ${await res.text()}`);
}

const BROADCAST = LINE_TO.some((t) => t.toLowerCase() === "all");

// ผู้ดูแลที่จะได้รับแจ้งเมื่อมีคนลงทะเบียนด้วยรหัส / ใส่รหัสผิดเกินกำหนด (เฉพาะ User ID ที่ขึ้นต้นด้วย U)
const ADMINS = (LINE_ADMIN.length ? LINE_ADMIN : LINE_TO.filter((t) => t.toLowerCase() !== "all").slice(0, 1))
  .filter((id) => id.startsWith("U"));

async function lineDisplayName(userId: string): Promise<string> {
  try {
    const res = await fetch(`https://api.line.me/v2/bot/profile/${userId}`, {
      headers: { Authorization: `Bearer ${LINE_TOKEN}` },
    });
    if (!res.ok) return "ไม่ทราบชื่อ";
    const profile = await res.json();
    return String(profile?.displayName || "ไม่ทราบชื่อ");
  } catch {
    return "ไม่ทราบชื่อ";
  }
}

// ---------------------------------------------------------------------
//  รายชื่อผู้รับแจ้งเตือน = LINE_TO + คนที่ใส่รหัสลับถูก (ตาราง line_subscribers)
// ---------------------------------------------------------------------
type Subscriber = { line_id: string; display_name: string | null; status: string; failed_attempts: number };

async function getSubscriber(lineId: string): Promise<Subscriber | null> {
  const { data, error } = await admin.from(SUBSCRIBER_TABLE).select("*").eq("line_id", lineId).maybeSingle();
  if (error) throw new Error(`อ่านตาราง ${SUBSCRIBER_TABLE} ไม่สำเร็จ: ${error.message}`);
  return data as Subscriber | null;
}

async function saveSubscriber(row: Partial<Subscriber> & { line_id: string }) {
  const { error } = await admin.from(SUBSCRIBER_TABLE).upsert({ ...row, updated_at: new Date().toISOString() });
  if (error) throw new Error(`บันทึกตาราง ${SUBSCRIBER_TABLE} ไม่สำเร็จ: ${error.message}`);
}

async function activeSubscriberIds(): Promise<string[]> {
  if (!JOIN_PASSWORD) return [];
  const { data, error } = await admin.from(SUBSCRIBER_TABLE).select("line_id").eq("status", "active");
  if (error) {
    console.error(`อ่านตาราง ${SUBSCRIBER_TABLE} ไม่สำเร็จ:`, error.message);
    return [];
  }
  return (data ?? []).map((r: any) => String(r.line_id));
}

async function allRecipients(): Promise<string[]> {
  const fixed = LINE_TO.filter((t) => t.toLowerCase() !== "all");
  return [...new Set([...fixed, ...(await activeSubscriberIds())])];
}

async function isAllowed(source: Record<string, string | undefined>): Promise<boolean> {
  if (BROADCAST) return true;
  // คนที่ตั้งไว้ใน CONFIRMERS / CHECKERS (ชื่อ LINE หรือ User ID) มีสิทธิ์เสมอ
  if (source.userId && (await hasRole(CONFIRMERS, source.userId, source) || await hasRole(CHECKERS, source.userId, source))) return true;
  const ids = [source.userId, source.groupId, source.roomId].filter(Boolean) as string[];
  if (ids.some((id) => LINE_TO.includes(id))) return true;
  if (!JOIN_PASSWORD) return false;
  for (const id of ids) {
    const sub = await getSubscriber(id);
    if (sub?.status === "active") return true;
  }
  return false;
}

async function notifyAdmins(text: string) {
  for (const id of ADMINS) {
    await linePost("push", { to: id, messages: [{ type: "text", text }] });
  }
}

async function reply(event: any, text: string) {
  await linePost("reply", { replyToken: event.replyToken, messages: [{ type: "text", text }] });
}

// เปรียบเทียบรหัสแบบใช้เวลาเท่ากัน (กันการเดารหัสจากเวลาตอบ)
function samePassword(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// พิมพ์ "/password 123456" (ในแชตส่วนตัว = เพิ่มตัวเอง, ในกลุ่ม = เพิ่มทั้งกลุ่ม)
async function handlePassword(event: any, given: string) {
  if (!JOIN_PASSWORD) {
    await reply(event, "ระบบนี้ยังไม่เปิดให้ลงทะเบียนด้วยรหัส");
    return;
  }
  const src = event.source ?? {};
  const lineId: string | undefined = src.groupId ?? src.roomId ?? src.userId;
  if (!lineId) return;
  const isGroup = Boolean(src.groupId || src.roomId);

  if (LINE_TO.includes(lineId)) {
    await reply(event, "✅ อยู่ในรายชื่อรับแจ้งเตือนอยู่แล้ว");
    return;
  }

  const current = await getSubscriber(lineId);
  if (current?.status === "blocked") {
    await reply(event, "⛔ ใส่รหัสผิดเกินกำหนด ถูกระงับแล้ว กรุณาติดต่อผู้ดูแล");
    return;
  }
  if (current?.status === "active") {
    await reply(event, "✅ อยู่ในรายชื่อรับแจ้งเตือนอยู่แล้ว");
    return;
  }

  const name = src.userId ? await lineDisplayName(src.userId) : "ไม่ทราบชื่อ";

  if (samePassword(given, JOIN_PASSWORD)) {
    await saveSubscriber({ line_id: lineId, display_name: name, status: "active", failed_attempts: 0 });
    await reply(
      event,
      `✅ ลงทะเบียนสำเร็จ${isGroup ? " (ทั้งกลุ่มนี้)" : ""}\nระบบจะแจ้งเวลา 08:00 น. เฉพาะวันที่มีบิลใกล้ครบ/ครบ/เลยกำหนด หรือรอใส่ราคา\nพิมพ์ "รายงาน" เพื่อดูสรุปได้ทันที\n\n⛔ ห้ามบอกรหัสหรือส่งต่อบัญชีนี้ให้ผู้อื่น`,
    );
    await notifyAdmins(
      `🔑 มีผู้ลงทะเบียนด้วยรหัสใหม่\nชื่อ LINE: ${name}${isGroup ? " (ในกลุ่ม)" : ""}\nID: ${lineId}\n\nถ้าไม่รู้จัก: เปลี่ยน status เป็น blocked ในตาราง ${SUBSCRIBER_TABLE} และเปลี่ยน JOIN_PASSWORD`,
    );
    return;
  }

  const failed = (current?.failed_attempts ?? 0) + 1;
  const blocked = failed >= MAX_WRONG_ATTEMPTS;
  await saveSubscriber({
    line_id: lineId,
    display_name: name,
    status: blocked ? "blocked" : "pending",
    failed_attempts: failed,
  });
  if (blocked) {
    await reply(event, "⛔ ใส่รหัสผิดเกินกำหนด ถูกระงับแล้ว กรุณาติดต่อผู้ดูแล");
    await notifyAdmins(`⚠️ มีคนใส่รหัสผิด ${failed} ครั้ง ถูกระงับแล้ว\nชื่อ LINE: ${name}\nID: ${lineId}`);
  } else {
    await reply(event, `❌ รหัสไม่ถูกต้อง (เหลือ ${MAX_WRONG_ATTEMPTS - failed} ครั้ง)`);
  }
}

// พิมพ์ "/ออก" -> เลิกรับแจ้งเตือน
async function handleLeave(event: any) {
  const src = event.source ?? {};
  const lineId: string | undefined = src.groupId ?? src.roomId ?? src.userId;
  if (!lineId) return;
  if (LINE_TO.includes(lineId)) {
    await reply(event, "บัญชีนี้เป็นผู้ดูแล (อยู่ใน LINE_TO) ต้องลบออกใน Supabase Secrets");
    return;
  }
  const current = await getSubscriber(lineId);
  if (current?.status !== "active") {
    await reply(event, "บัญชีนี้ไม่ได้อยู่ในรายชื่อรับแจ้งเตือน");
    return;
  }
  await saveSubscriber({ line_id: lineId, status: "left", failed_attempts: 0 });
  await reply(event, "👋 เลิกรับแจ้งเตือนแล้ว");
}

// มีคนเพิ่มบอทเป็นเพื่อน
async function handleFollow(event: any) {
  if (BROADCAST || !event.replyToken) return; // โหมดส่งทุกคน: ใช้ข้อความทักทายใน LINE OA Manager แทน
  if (await isAllowed(event.source ?? {})) {
    await reply(event, "✅ บัญชีของคุณอยู่ในรายชื่อรับแจ้งเตือนแล้ว\nระบบจะส่งสรุปทุกวันเวลา 08:00 น.");
    return;
  }
  await reply(
    event,
    JOIN_PASSWORD
      ? "บัญชีนี้ใช้สำหรับเจ้าหน้าที่เท่านั้น\nถ้าได้รับรหัสจากผู้ดูแล ให้พิมพ์\n/password ตามด้วยรหัส"
      : "⛔ บัญชีของคุณยังไม่ได้รับสิทธิ์รับแจ้งเตือน กรุณาติดต่อผู้ดูแล",
  );
}

async function pushToAll(messages: unknown[]): Promise<number> {
  // ส่งได้สูงสุด 5 ข้อความต่อครั้ง
  if (BROADCAST) {
    // ส่งให้ทุกคนที่เพิ่มบอทเป็นเพื่อน (ไม่รวมคนที่บล็อกบอท)
    for (let i = 0; i < messages.length; i += 5) {
      await linePost("broadcast", { messages: messages.slice(i, i + 5) });
    }
    return -1;
  }
  const recipients = await allRecipients();
  for (const to of recipients) {
    try {
      for (let i = 0; i < messages.length; i += 5) {
        await linePost("push", { to, messages: messages.slice(i, i + 5) });
      }
    } catch (err) {
      // คนหนึ่งส่งไม่ได้ (เช่น บล็อกบอท) ไม่ให้กระทบคนอื่น
      console.error(`ส่งให้ ${to} ไม่สำเร็จ:`, err);
    }
  }
  return recipients.length;
}

async function verifyLineSignature(rawBody: string, signature: string): Promise<boolean> {
  if (!LINE_SECRET || !signature) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(LINE_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return expected === signature;
}

// =====================================================================
//  ลงทะเบียนตั๋วปุ๋ยผ่าน LINE ด้วย AI
//  ส่งรูป (การ์ดยืนยันคำสั่งซื้อ / บิล / ลายมือ) หรือพิมพ์ข้อความออเดอร์ หาบอทในแชตส่วนตัว
//  -> AI อ่าน -> สร้าง "ร่างบิล" -> พิมพ์ราคา / เลือกร้าน / วันครบกำหนด -> กดบันทึก
// =====================================================================

const AI_PROVIDER = env("AI_PROVIDER", "typhoon").toLowerCase();       // typhoon | claude | gemini
const AI_FALLBACK = env("AI_FALLBACK").toLowerCase();                   // ตัวสำรอง (ไม่บังคับ)
const TYPHOON_API_KEY = env("TYPHOON_API_KEY");
const TYPHOON_OCR_MODEL = env("TYPHOON_OCR_MODEL", "typhoon-ocr-v1.5");
const TYPHOON_TEXT_MODEL = env("TYPHOON_TEXT_MODEL", "typhoon-v2.5-30b-a3b-instruct");
const ANTHROPIC_API_KEY = env("ANTHROPIC_API_KEY");
const CLAUDE_MODEL = env("CLAUDE_MODEL", "claude-haiku-5-5");
const GEMINI_API_KEY = env("GEMINI_API_KEY");
const GEMINI_MODEL = env("GEMINI_MODEL", "gemini-flash-latest");
const OWN_SHOP_NAMES = env("OWN_SHOP_NAMES", "ทรัพย์สินการเกษตร").split(",").map((s) => s.trim()).filter(Boolean);
const DEFAULT_CREDIT_DAYS = Math.max(0, Number(env("DEFAULT_CREDIT_DAYS", "30")) || 30);
const DRAFT_TABLE = "line_drafts";
const STOCK_TABLE = "line_stock_in";
const SHOP_AUTO_PICK = 0.6; // ตรงตั้งแต่ 60% ขึ้นไป เลือกร้านให้อัตโนมัติ
// โหมดกลุ่ม: บอทอ่านรูปที่ส่งในกลุ่ม LINE เอง (กลุ่มต้องลงทะเบียน /password หรืออยู่ใน LINE_TO)
const GROUP_MODE = env("GROUP_MODE", "true").toLowerCase() !== "false";
// อ่านข้อความออเดอร์ที่พิมพ์ในกลุ่มด้วยไหม (ปิดไว้ก่อน กันซ้ำกับรูปการ์ดของออเดอร์เดียวกัน)
const GROUP_TEXT_ORDERS = env("GROUP_TEXT_ORDERS", "true").toLowerCase() !== "false";
// คนที่กด "บันทึก" ได้ (User ID คั่นด้วย ,) เช่น คนที่ 1 และคนที่ 3  ถ้าไม่ใส่ = ทุกคนที่มีสิทธิ์
const idList = (k: string) => env(k).split(",").map((s) => s.trim()).filter(Boolean);
// ตรวจ 2 ชั้น:
//  CONFIRMERS = คนที่กด "ยืนยัน ส่งให้ตรวจ" ได้ (เช่น คนที่ 1)   [ชื่อเดิม APPROVERS ก็ใช้ได้]
//  CHECKERS   = คนที่กด "ตรวจผ่าน เข้าระบบ" ได้ (เช่น คนที่ 3)
//  ถ้าไม่ใส่ CHECKERS = ชั้นเดียว (คนยืนยันกดบันทึกเข้าระบบได้เลย)
const CONFIRMERS = idList("CONFIRMERS").length ? idList("CONFIRMERS") : idList("APPROVERS");
const CHECKERS = idList("CHECKERS");
const TWO_STEP = CHECKERS.length > 0;
// พอคนที่ 1 ยืนยัน ส่งการ์ดไปหาคนที่ 3 ในแชตส่วนตัวอัตโนมัติ (ปิดได้: NOTIFY_CHECKERS=false)
const NOTIFY_CHECKERS = env("NOTIFY_CHECKERS", "true").toLowerCase() !== "false";
// เก็บรูปต้นฉบับไว้ให้คนตรวจเทียบ (Supabase Storage แบบส่วนตัว)
const IMAGE_BUCKET = env("IMAGE_BUCKET", "line-images");
const IMAGE_LINK_DAYS = 30;

// ---------------------------------------------------------------------
//  สิทธิ์ตามชื่อ LINE หรือ User ID
// ---------------------------------------------------------------------
const BINDING_TABLE = "line_role_bindings";
// ใส่ได้ 3 แบบ: "Uxxxxxxxx", "Uxxxxxxxx:ชื่อ" (แนะนำ), หรือ "ชื่อ LINE" อย่างเดียว
const ID_ENTRY = /^\s*(U[0-9a-f]{32})\s*(?:[:=(]\s*(.*?)\s*\)?)?\s*$/i;
const isUserIdStr = (s: string) => ID_ENTRY.test(s);
const entryId = (s: string) => s.match(ID_ENTRY)?.[1] ?? "";
const entryLabel = (s: string) => (s.match(ID_ENTRY)?.[2] ?? "").trim();
const normName = (s: string) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const roleIds = (list: string[]) => list.filter(isUserIdStr).map(entryId);
const roleNames = (list: string[]) => list.filter((x) => !isUserIdStr(x));

const nameCache = new Map<string, string>();
// ชื่อ LINE ของคนนั้น (ในกลุ่มใช้ชื่อสมาชิกกลุ่ม เพราะบางคนไม่ได้เพิ่มบอทเป็นเพื่อน)
async function displayNameFor(userId: string, src?: any): Promise<string> {
  if (nameCache.has(userId)) return nameCache.get(userId)!;
  const urls: string[] = [];
  if (src?.groupId) urls.push(`https://api.line.me/v2/bot/group/${src.groupId}/member/${userId}`);
  if (src?.roomId) urls.push(`https://api.line.me/v2/bot/room/${src.roomId}/member/${userId}`);
  urls.push(`https://api.line.me/v2/bot/profile/${userId}`);
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${LINE_TOKEN}` } });
      if (!res.ok) continue;
      const name = String((await res.json())?.displayName || "").trim();
      if (name) { nameCache.set(userId, name); return name; }
    } catch { /* ลองอันถัดไป */ }
  }
  return "ไม่ทราบชื่อ";
}

async function getBinding(name: string): Promise<string | null> {
  const { data } = await admin.from(BINDING_TABLE).select("user_id").eq("name", normName(name)).maybeSingle();
  return (data as any)?.user_id ?? null;
}

const warnedSpoof = new Set<string>();
// คนนี้อยู่ในรายชื่อ (ด้วย User ID หรือชื่อ LINE) ไหม  ชื่อจะผูกกับบัญชีแรกที่ใช้
async function hasRole(list: string[], userId: string | undefined, src?: any): Promise<boolean> {
  if (!userId || !list.length) return false;
  if (roleIds(list).includes(userId)) return true;
  const names = roleNames(list).map(normName);
  if (!names.length) return false;
  const name = normName(await displayNameFor(userId, src));
  if (!names.includes(name)) return false;
  const bound = await getBinding(name);
  if (!bound) {
    const { error } = await admin.from(BINDING_TABLE).insert({ name, user_id: userId });
    if (error) { console.warn(`ผูกชื่อไม่สำเร็จ (สร้างตาราง ${BINDING_TABLE} หรือยัง?):`, error.message); return true; }
    await notifyAdmins(`🔗 ผูกชื่อ "${name}" กับบัญชี LINE นี้แล้ว (${userId})\nถ้าผิดคน ลบได้ในตาราง ${BINDING_TABLE}`).catch(() => {});
    return true;
  }
  if (bound === userId) return true;
  if (!warnedSpoof.has(userId)) {
    warnedSpoof.add(userId);
    await notifyAdmins(`⚠️ มีบัญชีอื่นใช้ชื่อ "${name}" แต่ไม่ใช่บัญชีที่ผูกไว้\nบัญชีนี้: ${userId}\nบอทไม่ให้สิทธิ์`).catch(() => {});
  }
  return false;
}

const canCheck = async (userId: string, src?: any) =>
  TWO_STEP ? hasRole(CHECKERS, userId, src) : (!CONFIRMERS.length || await hasRole(CONFIRMERS, userId, src));
const canConfirm = async (userId: string, src?: any) =>
  !CONFIRMERS.length || await hasRole(CONFIRMERS, userId, src) || await hasRole(CHECKERS, userId, src);
const isChecker = (userId: string, src?: any) => hasRole(CHECKERS, userId, src);

// ใครส่งออเดอร์ให้ AI อ่าน / กดปุ่มในร่างบิลได้: เฉพาะคนใน CONFIRMERS หรือ CHECKERS
// (ถ้ายังไม่ได้ตั้งทั้งสองตัว ใช้สิทธิ์แบบเดิม: กลุ่มที่ลงทะเบียน / /password)
async function canRegister(userId: string | undefined, src?: any): Promise<boolean> {
  if (!userId) return false;
  if (!CONFIRMERS.length && !CHECKERS.length) return await isAllowed(src ?? { type: "user", userId });
  return (await hasRole(CONFIRMERS, userId, src)) || (await hasRole(CHECKERS, userId, src));
}
const noRoleText = (userId: string, name: string) =>
  `⛔ ${name || "บัญชีนี้"} ยังไม่มีสิทธิ์ส่งออเดอร์\nให้ผู้ดูแลเพิ่มบรรทัดนี้ใน CONFIRMERS หรือ CHECKERS:\n${userId}:${name}`;

// User ID ของคนตรวจ (สำหรับส่งการ์ดหา) = ID ที่ใส่ตรง ๆ + ชื่อที่ผูกบัญชีแล้ว
async function checkerIds(): Promise<{ ids: string[]; missing: string[] }> {
  const ids = [...roleIds(CHECKERS)];
  const missing: string[] = [];
  for (const n of roleNames(CHECKERS)) {
    const id = await getBinding(n);
    if (id) ids.push(id); else missing.push(n.trim());
  }
  return { ids: [...new Set(ids)], missing };
}

// ชื่อที่ใช้แสดงในข้อความ แทน "คนที่ 1 / คนที่ 3"
let CONFIRMER_LABEL = "คนยืนยัน";
let CHECKER_LABEL = "คนตรวจ";
async function refreshRoleLabels() {
  const label = async (list: string[], fallback: string) => {
    if (!list.length) return fallback;
    const out: string[] = [];
    for (const x of list) out.push(isUserIdStr(x) ? (entryLabel(x) || await displayNameFor(entryId(x))) : x.trim());
    return out.filter((n) => n && n !== "ไม่ทราบชื่อ").join(" / ") || fallback;
  };
  CONFIRMER_LABEL = await label(CONFIRMERS, "คนยืนยัน");
  CHECKER_LABEL = await label(CHECKERS, "คนตรวจ");
}
const MAX_ORDERS_PER_IMAGE = 10;

// ยี่ห้อหลักที่รู้จัก (ใช้เป็นปุ่มให้เลือกตอนบอทถามว่าตัวย่อคืออะไร)
const KNOWN_BRANDS = env("KNOWN_BRANDS", "เจียไต๋,เจียไต๋ กระต่าย,หัววัว,เรือใบ,รุ่งอรุณ,ศักดิ์สยาม,นกปากห่าง,รถเกษตร").split(",").map((s) => s.trim()).filter(Boolean);
const ALIAS_TABLE = "line_brand_aliases";
// กฎตัวย่อแบบขึ้นต้น: "ox" = หัววัว (ox แปลว่าวัว) -> ox, oxp, oxpc, oxcis ... เป็นหัววัวทั้งหมด
// เพิ่มได้ใน Secrets ชื่อ BRAND_PREFIXES เช่น ox=หัววัว,cp=เจียไต๋
const BRAND_PREFIXES: [string, string][] = env("BRAND_PREFIXES", "ox=หัววัว").split(",")
  .map((pair) => pair.split("=").map((x) => x.trim()) as [string, string])
  .filter(([pre, brand]) => pre && brand)
  .map(([pre, brand]) => [pre.toLowerCase(), brand]);
// ชื่อเล่น / คีย์เวิร์ดของแต่ละยี่ห้อ  รูปแบบ: ยี่ห้อ:คำ|คำ|คำ ; ยี่ห้อ:คำ|คำ
// แก้ได้ใน Secrets ชื่อ BRAND_KEYWORDS
const BRAND_KEYWORDS: [string, string[]][] = env(
  "BRAND_KEYWORDS",
  "เรือใบ:เรือใบ|เรือใบไข่มุก|เรือใบไขมุก|ไข่มุก|ไขมุก|เรือใบไวกิ้ง|ไวกิ้ง|viking|เรือ;รุ่งอรุณ:รุ่งอรุณ;นกปากห่าง:นกปากห่าง|นก;หัววัว:หัววัว|วัว;เจียไต๋:เจียไต๋|เจี้ยไต๋|เจียไต้|เจ๊ไถ|chiatai|chia tai;เจียไต๋ กระต่าย:กระต่าย|หร่ะต่าย|ระต่าย;ศักดิ์สยาม:ศักดิ์สยาม|ศักย์สยาม|ศักสยาม",
).split(";").map((part) => {
  const [brand, words] = part.split(":");
  return [String(brand ?? "").trim(), String(words ?? "").split("|").map((w) => w.trim().toLowerCase().replace(/\s+/g, "")).filter(Boolean)] as [string, string[]];
}).filter(([b, w]) => b && w.length);

// แปลงชื่อเล่นเป็นชื่อยี่ห้อจริง เช่น "เรือ" -> "เรือใบ", "เจ๊ไถ" -> "เจียไต๋"
function brandFromKeyword(token: string): { brand: string; exact: boolean } | null {
  const t = String(token || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!t) return null;
  for (const [brand, words] of BRAND_KEYWORDS) {
    for (const w of words.slice().sort((a, b) => b.length - a.length)) {
      if (t === w) return { brand, exact: true };
      if (t.startsWith(w)) return { brand, exact: false };
    }
  }
  return null;
}

const chatIdOf = (src: any): string => String(src?.groupId ?? src?.roomId ?? src?.userId ?? "");
const isGroupChat = (src: any) => src?.type === "group" || src?.type === "room";

type DraftItem = { formula: string; brand: string; qty: number; price: number | null; last_price: number | null };
type ShopCandidate = { name: string; score: number };
type Draft = {
  id: string;
  line_id: string;   // คนที่กำลังจัดการร่างนี้ (คนส่งรูป หรือคนที่กดใส่ราคา/เลือกร้านล่าสุด)
  chat_id: string;   // แชตที่ร่างนี้อยู่ (User ID หรือ Group ID)
  sender_name: string | null;
  supplier: string | null;
  order_no: string | null;
  kind: "customer" | "stock";
  shop_raw: string | null;
  shop_name: string | null;
  shop_score: number | null;
  shop_candidates: ShopCandidate[];
  plate: string | null;
  bill_date: string | null;
  due_date: string | null;
  credit_days: number | null;
  items: DraftItem[];
  pending_brand: string | null; // ตัวย่อยี่ห้อที่ยังไม่รู้ว่าคืออะไร (รอคนตอบ)
  kind_unsure: boolean;         // AI ไม่แน่ใจว่าเป็นของร้านเราหรือร้านลูกค้า
  image_hash: string | null;    // ลายนิ้วมือของรูป ใช้ดูว่าเคยส่งรูปนี้แล้วหรือยัง
  dup_note: string | null;      // ถ้าดูเหมือนซ้ำกับรายการเดิม จะมีข้อความอธิบาย
  dup_ok: boolean;              // คนยืนยันแล้วว่าตั้งใจลงซ้ำ
  confirmed_by: string | null;  // ชื่อคนที่กด "ยืนยัน ส่งให้ตรวจ" (คนที่ 1)
  source_text: string | null;   // ข้อความต้นฉบับ (กรณีพิมพ์ออเดอร์ ไม่ใช่รูป)
  confirmed_at: string | null;
  step: string; // review | await_dup | await_brand | await_qty | await_kind | await_price | await_shop | await_plate | await_items | saved | cancelled
  saved_order_id: string | null;
  created_at?: string;
};

// ---------------------------------------------------------------------
//  LINE helpers
// ---------------------------------------------------------------------
async function lineApi(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${LINE_TOKEN}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`LINE ${url} ${res.status}: ${await res.text()}`);
}

// ตอบกลับด้วย reply token (ฟรี) ถ้าหมดอายุแล้วค่อย push
async function replyOrPush(event: any, messages: unknown[]) {
  const msgs = messages.slice(0, 5);
  if (!event?.replyToken) { // ไม่มี reply token (เช่น ส่งไปแชตส่วนตัวจากคำสั่งในกลุ่ม) -> push เลย
    const to = chatIdOf(event?.source);
    if (to) await linePost("push", { to, messages: msgs });
    return;
  }
  try {
    await linePost("reply", { replyToken: event.replyToken, messages: msgs });
  } catch (err) {
    const to = chatIdOf(event?.source);
    if (!to) throw err;
    console.warn("reply ไม่สำเร็จ ใช้ push แทน:", err);
    await linePost("push", { to, messages: msgs });
  }
}

async function showLoading(userId: string) {
  try {
    await lineApi("https://api.line.me/v2/bot/chat/loading/start", { chatId: userId, loadingSeconds: 30 });
  } catch { /* ไม่สำคัญ */ }
}

async function downloadLineImage(messageId: string): Promise<{ base64: string; mime: string; hash: string; bytes: Uint8Array }> {
  const res = await fetch(`https://api-data.line.me/v2/bot/message/${messageId}/content`, {
    headers: { Authorization: `Bearer ${LINE_TOKEN}` },
  });
  if (!res.ok) throw new Error(`ดาวน์โหลดรูปจาก LINE ไม่สำเร็จ (${res.status})`);
  const mime = res.headers.get("content-type") || "image/jpeg";
  const bytes = new Uint8Array(await res.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hash = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { base64: btoa(binary), mime, hash, bytes };
}

// ---------------------------------------------------------------------
//  รูปต้นฉบับ: เก็บใน Storage แล้วสร้างลิงก์ชั่วคราวให้ LINE แสดงรูป
// ---------------------------------------------------------------------
const imagePath = (hash: string) => `${hash}.jpg`;

async function storeImage(img: { hash: string; bytes: Uint8Array; mime: string }) {
  const { error } = await admin.storage.from(IMAGE_BUCKET).upload(imagePath(img.hash), img.bytes, {
    contentType: img.mime || "image/jpeg", upsert: true,
  });
  if (error) console.warn(`เก็บรูปไม่สำเร็จ (สร้าง bucket ${IMAGE_BUCKET} หรือยัง?):`, error.message);
}

async function imageLink(hash: string | null): Promise<string | null> {
  if (!hash) return null;
  const { data, error } = await admin.storage.from(IMAGE_BUCKET).createSignedUrl(imagePath(hash), IMAGE_LINK_DAYS * 86400);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

// ข้อความ/รูป ต้นฉบับ สำหรับแนบให้คนตรวจเทียบ
async function sourceMessages(d: Draft): Promise<unknown[]> {
  const url = await imageLink(d.image_hash);
  if (url) {
    return [
      { type: "text", text: "🖼 รูปต้นฉบับที่ส่งมา (ไว้เทียบกับการ์ด)" },
      { type: "image", originalContentUrl: url, previewImageUrl: url },
    ];
  }
  if (d.source_text) return [{ type: "text", text: `📝 ข้อความต้นฉบับ:\n${d.source_text.slice(0, 1500)}` }];
  return [];
}

const textMsg = (text: string, quickReply?: unknown) => (quickReply ? { type: "text", text, quickReply } : { type: "text", text });

// ---------------------------------------------------------------------
//  AI: อ่านรูป / ข้อความ -> JSON
// ---------------------------------------------------------------------
const EXTRACT_PROMPT = `คุณเป็นผู้ช่วยลงทะเบียนตั๋วปุ๋ยของร้าน "${OWN_SHOP_NAMES[0] || "ร้านเรา"}" (ตัวแทนจำหน่ายปุ๋ย)
อ่านข้อมูลคำสั่งซื้อปุ๋ยจากเอกสาร แล้วตอบเป็น JSON อย่างเดียว ไม่ต้องมีคำอธิบาย

รูปแบบ:
{"orders":[{
  "supplier": "บริษัท/แบรนด์ผู้ผลิตที่ออกเอกสาร เช่น เจียไต๋, หัววัว, เรือใบ, ศักดิ์สยาม, กระต่าย หรือ null",
  "order_no": "เลขคำสั่งซื้อ เช่น 123456 (ไม่ต้องมี #) หรือ null",
  "customer_shop": "ชื่อร้านลูกค้าตามที่เห็นจริง ถ้าถูกตัดให้คงไว้แค่ส่วนที่เห็น หรือ null",
  "is_own_shop": true/false,
  "owner_unsure": true ถ้าไม่แน่ใจจริง ๆ ว่าเป็นของร้านเราหรือร้านลูกค้า ไม่งั้น false,
  "plates": ["ทะเบียนรถ เช่น 12-3456 สุรินทร์"],
  "items": [{"formula":"15-15-15","brand":"ยี่ห้อ/ตัวย่อตามที่เขียนจริง ห้ามแปลหรือเดา เช่น RUS, Blue, เรือใบ, oxp, oxpc หรือ \\"\\"","qty_tons":8.5,"price":null}],
  "bill_date": "YYYY-MM-DD เป็นปี ค.ศ. หรือ null"
}]}

กฎสำคัญ (รูปแบบการเขียนไม่ตายตัว ให้ดูจากความหมาย ไม่ใช่ตำแหน่ง):
- บรรทัด "ร้านค้าตัวแทน" / "ตัวแทนจำหน่าย" คือร้านเราเอง ห้ามใช้เป็นชื่อลูกค้า
- ชื่อร้านลูกค้าอาจเขียนได้หลายแบบ เช่น "คำสั่งซื้อจากร้าน: X", "หมายเหตุ: ร้าน X", "หมายเหตุ X", "ร้าน X", "ร้านX", "ลูกค้า X", "ส่ง X"
  หรือเป็นชื่อลอย ๆ บรรทัดสุดท้าย (เช่น "สมบูรณ์การค้า")
- ถ้ามีแค่คำว่า "ร้าน" เฉย ๆ ไม่มีชื่อต่อท้าย (เช่น "หมายเหตุ: ร้าน" หรือข้อความจบด้วย "...ตัน ร้าน")
  แปลว่าสินค้าเข้าร้านเราเอง ให้ is_own_shop = true และ customer_shop = null
- ถ้าชื่อร้านที่เขียนคือร้านเราเอง ("${OWN_SHOP_NAMES.join('", "')}") ก็ให้ is_own_shop = true
- ชื่อคนขับรถ คนขน ลูกน้อง (เช่น "นายสมชาย ..."), เบอร์โทร, จำนวนกระสอบ, คำว่า "รถพ่วง" ไม่ใช่ชื่อร้าน ห้ามใส่ใน customer_shop
- คำว่า "รอ", "รถ", "ยศ.", "สร." หน้าเลขทะเบียน เป็นแค่คำนำหน้า/ตัวย่อจังหวัด ให้เก็บเลขทะเบียน
- ชื่อบริษัท/แบรนด์ เช่น เจียไต๋, หัววัว, เรือใบ, ศักดิ์สยาม, กระต่าย, รถเกษตร ถ้าเขียนติดกับสูตร ให้ใส่เป็น brand ของสูตรนั้น
- ชื่อเล่นที่ใช้กันบ่อย: "เรือ" / "ไข่มุก" / "เรือใบไข่มุก" / "ไวกิ้ง" / "เรือใบไวกิ้ง" = เรือใบ (บริษัทปุ๋ยไวกิ้ง), "รุ่งอรุณ" เป็นอีกตราหนึ่งของบริษัทเดียวกัน, "นก" = นกปากห่าง, "วัว" หรือตัวย่อขึ้นต้นด้วย ox = หัววัว, "เจ๊ไถ" = เจียไต๋
- "กระต่าย" เป็นยี่ห้อหนึ่งของเจียไต๋ (ราคาถูกกว่า)
- ถ้าชื่อบริษัทสะกดผิดเล็กน้อย (เช่น "เจี้ยไต๋", "ศักย์สยาม", "เรื่อใบ") ให้แก้เป็นชื่อที่ถูก (เจียไต๋, ศักดิ์สยาม, เรือใบ)
- ตัวย่อหลังสูตร เช่น oxp, oxcis, oxpc, แต่น, บลู ให้ใส่ใน brand ตามที่เขียนจริง ห้ามแปลงเป็นชื่ออื่นเอง (ระบบจะถามคนเองถ้าไม่รู้จัก)
- "ใส่ 30.500 ตัน" คือน้ำหนักรวมของรถ ไม่ใช่รายการสินค้า ให้ดูจำนวนตันของแต่ละสูตรแทน
- ปี พ.ศ. ให้ลบ 543 เป็น ค.ศ. (เช่น 18 กันยายน 2569 -> 2026-09-18)
- จำนวนเป็นตัน (TON = ตัน) ห้ามเดาตัวเลข ถ้าอ่านไม่ออกให้ใส่ 0
- ห้ามเอาราคามาใส่ qty_tons: ตัวเลขหลักพันขึ้นไป (เช่น 18800, 18,800, 21500) หรือที่มีคำว่า บาท / ราคา / @ / ละ คือ "ราคาต่อตัน" ให้ใส่ใน price ไม่มีราคาให้ price = null
- จำนวนตันต่อรายการปกติไม่เกิน 100 ตัน
- ข้อความอาจมาจากการพิมพ์ด้วยเสียง คำอาจติดกันหรือสะกดผิดตามเสียง เช่น "ซับไพบูลย์" = ทรัพย์ไพบูลย์ ให้เดาจากความหมาย
- "ออกบิลวันนี้" / "บิลเมื่อวาน" คือวันที่บิล ไม่ใช่ส่วนของชื่อร้าน
- ทะเบียนอาจพูดเป็นคำ: "ขีด" = -, "ทับ"/"พ่วง"/"หาง" = ทะเบียนคันที่ 2 (เปลี่ยนเลขท้าย), "ก.ไก่" = ก, ตัวเลขอาจอ่านทีละหลัก (เจ็ดศูนย์ = 70) อ่านเป็นจำนวน (เจ็ดสิบ = 70) หรืออ่านเป็นคู่ (สิบเอ็ด เจ็ดสิบเจ็ด = 1177)
- ทะเบียนรถเก๋ง/กระบะ เป็นแบบ เลข+ตัวอักษร+เลข เช่น "เก้ากอไก่ทอผู้เฒ่า 1177" = 9กฒ 1177 (ทอผู้เฒ่า = ฒ)
- ทะเบียนรถอาจเขียนแบบอ่านออกเสียง เช่น "สอเสือรอเรือ. เจ็ดศูนย์-3492 / เก้าสาม" = สร.70-3492 และ 70-3493
- ตัวเลขอาจเขียนเป็นคำไทยหรือเลขไทย เช่น "ยี่สิบเอ็ด เจ็ด สิบสี่" = 21-7-14, "ยี่เอ็ด" = 21, "ห้าตัน" = 5 ตัน, "๑๕-๑๕-๑๕" = 15-15-15
- สูตรปุ๋ยเขียนแบบ ตัวเลข-ตัวเลข-ตัวเลข ตัดคำว่า RB หรือขนาดถุง 50kg ออก
- ทะเบียนแบบ 12-3456/3457 หรือ 12-3456/57 หรือ 12-3456,3457 คือ 2 คัน: "12-3456", "12-3457"
- ลำดับบรรทัดไม่ตายตัว และบางอย่างอาจไม่มี ให้แยกแต่ละท่อนจาก "ลักษณะของข้อความ" ไม่ใช่ตำแหน่ง:
  • ทะเบียนรถ = ตัวเลข-ตัวเลข เช่น 70-5623 (อาจมีตัวย่อจังหวัดนำหน้า เช่น อบ. ยศ. สร. รอ.)
  • เบอร์โทร = ตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0 (ไม่ใช่ทะเบียน ไม่ใช่จำนวน)
  • ชื่อคน = มีคำนำหน้า นาย/นาง/น.ส./นางสาว หรือเป็นชื่อ-นามสกุลคน ให้ข้าม ไม่ใช่ร้าน
  • สินค้า = สูตร ตัวเลข-ตัวเลข-ตัวเลข ตามด้วยจำนวนตัน
  • ชื่อร้าน = คำที่เหลือที่ไม่ใช่อย่างอื่นข้างบน อยู่ตรงไหนก็ได้ (มักอยู่ท้ายสุด อาจย่อสั้นมาก)
  • ถ้าไม่มีข้อมูลไหน ให้ใส่ null / [] / 0 ห้ามเดา ระบบจะถามคนเอง
- ถ้าเขียนยี่ห้อไว้แค่บรรทัดแรกของสินค้า บรรทัดถัดไปที่ไม่มียี่ห้อ ให้ใช้ยี่ห้อเดียวกับบรรทัดก่อนหน้า
- คำสั้น ๆ ที่อยู่ท้ายบรรทัดสินค้าสุดท้าย (หลังคำว่า "ตัน") คือชื่อร้านลูกค้าแบบย่อ แม้จะสั้นมาก เช่น "กิจ" ให้ใส่ใน customer_shop ตามที่เขียน (ระบบจะค้นชื่อเต็มเอง)
- เอกสารเดียวมีหลายคำสั่งซื้อได้ ให้แยกเป็นหลายรายการใน orders (เช่น ข้อความที่มี 1. 2. 3. หลายคัน หลายร้าน)
- รูปที่ส่งมามักเป็น "ภาพแคปหน้าจอแชต LINE" ที่มีหลายข้อความ:
  กล่องข้อความที่พนักงานพิมพ์แจ้งรถ (1 กล่อง = 1 ออเดอร์) และการ์ด "สั่งซื้อสินค้าเรียบร้อย" ของบริษัท (1 การ์ด = 1 ออเดอร์)
  ให้แยกทุกกล่อง/ทุกการ์ดเป็นออเดอร์ของตัวเอง ไม่ต้องรวมกัน
- ไม่ต้องสนข้อความระบบของแชต เช่น "อ่านแล้ว", เวลาส่ง, ชื่อวัน, "...เข้าร่วมกลุ่ม", "เชิญ...เข้ากลุ่ม", ปุ่ม "เข้าสู่ระบบ e-Ordering"
- ข้อความที่ไม่ใช่ออเดอร์ปุ๋ย (คุยเล่น ถามทาง สติกเกอร์) ไม่ต้องใส่
- ปกติร้านเราจะเขียนแค่คำว่า "ร้าน" ถ้าเขียนชื่อร้านอื่น คือร้านลูกค้า

ตัวอย่าง:
ข้อความ: "1.รถ 99-1234/35(รถพ่วง) นายสมชาย ใจดี ใส่ 30.500 ตัน (610 กระสอบ) โทร.08x-xxxxxxx หัววัว 15-15-15oxcis=30.5ตัน ร้าน"
ตอบ: {"orders":[{"supplier":"หัววัว","order_no":null,"customer_shop":null,"is_own_shop":true,"plates":["99-1234","99-1235"],"items":[{"formula":"15-15-15","brand":"หัววัว oxcis","qty_tons":30.5}],"bill_date":null}]}

ข้อความ: "ยศ.99-5678 15-15-15oxp=16ตัน สมบูรณ์การค้า"
ตอบ: {"orders":[{"supplier":null,"order_no":null,"customer_shop":"สมบูรณ์การค้า","is_own_shop":false,"plates":["ยศ.99-5678"],"items":[{"formula":"15-15-15","brand":"oxp","qty_tons":16}],"bill_date":null}]}

ข้อความ: "อบ.99-1111,1112
นาย สมชาย ตัวอย่าง
0812345678
ไวกิ้ง21-7-14 5 ตัน
8-24-24 1 ตัน
13-13-21 2 ตัน กิจ"
ตอบ: {"orders":[{"supplier":null,"order_no":null,"customer_shop":"กิจ","is_own_shop":false,"owner_unsure":false,"plates":["อบ.99-1111","99-1112"],"items":[{"formula":"21-7-14","brand":"ไวกิ้ง","qty_tons":5},{"formula":"8-24-24","brand":"ไวกิ้ง","qty_tons":1},{"formula":"13-13-21","brand":"ไวกิ้ง","qty_tons":2}],"bill_date":null}]}

ข้อความ: "รถ 99-4321/22 15-15-15แต่ม=10.5ตัน 15-7-18แต่ม=10ตัน หมายเหตุ ร้านรุ่งเรืองพาณิชย์"
ตอบ: {"orders":[{"supplier":null,"order_no":null,"customer_shop":"รุ่งเรืองพาณิชย์","is_own_shop":false,"plates":["99-4321","99-4322"],"items":[{"formula":"15-15-15","brand":"แต่ม","qty_tons":10.5},{"formula":"15-7-18","brand":"แต่ม","qty_tons":10}],"bill_date":null}]}

- ถ้าไม่ใช่เอกสารสั่งซื้อปุ๋ยเลย ให้ตอบ {"orders":[]}`;

type ExtractedOrder = {
  supplier?: string | null;
  order_no?: string | null;
  customer_shop?: string | null;
  is_own_shop?: boolean;
  owner_unsure?: boolean;
  plates?: string[];
  items?: { formula?: string; brand?: string; qty_tons?: number | string; price?: number | string | null }[];
  bill_date?: string | null;
};

function parseJsonLoose(text: string): any {
  const cleaned = text.replace(/```json|```/g, "").trim();
  try { return JSON.parse(cleaned); } catch { /* ลองหาวงเล็บ */ }
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
  throw new Error("AI ตอบกลับมาไม่ใช่ JSON");
}

async function openAiCompatChat(baseUrl: string, apiKey: string, model: string, content: unknown, jsonMode: boolean) {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 4000,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
      messages: [{ role: "user", content }],
    }),
  });
  if (!res.ok) throw new Error(`AI ${model} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  return String(data?.choices?.[0]?.message?.content ?? "");
}

async function extractWithTyphoon(input: { image?: { base64: string; mime: string }; text?: string }) {
  if (!TYPHOON_API_KEY) throw new Error("ยังไม่ได้ตั้ง TYPHOON_API_KEY");
  const base = "https://api.opentyphoon.ai/v1";
  let docText = input.text ?? "";
  if (input.image) {
    docText = await openAiCompatChat(base, TYPHOON_API_KEY, TYPHOON_OCR_MODEL, [
      { type: "text", text: "Extract all text in this image exactly as it appears, line by line, in reading order. Keep Thai text and numbers exactly as written. Return plain text only." },
      { type: "image_url", image_url: { url: `data:${input.image.mime};base64,${input.image.base64}` } },
    ], false);
    console.log("[AI] OCR text:", docText.slice(0, 2000));
  }
  const out = await openAiCompatChat(base, TYPHOON_API_KEY, TYPHOON_TEXT_MODEL,
    `${promptWithRef()}\n\nเอกสาร:\n"""\n${docText}\n"""`, false);
  console.log("[AI] JSON answer:", out.slice(0, 2000));
  let result: any = null;
  try { result = parseJsonLoose(out); } catch (err) { console.warn("[AI] แปลง JSON ไม่ได้:", err); }
  return { result, docText };
}

async function extractWithClaude(input: { image?: { base64: string; mime: string }; text?: string }) {
  if (!ANTHROPIC_API_KEY) throw new Error("ยังไม่ได้ตั้ง ANTHROPIC_API_KEY");
  const content: unknown[] = [];
  if (input.image) content.push({ type: "image", source: { type: "base64", media_type: input.image.mime, data: input.image.base64 } });
  content.push({ type: "text", text: input.text ? `${promptWithRef()}\n\nเอกสาร:\n"""\n${input.text}\n"""` : promptWithRef() });
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 4000, temperature: 0, messages: [{ role: "user", content }] }),
  });
  if (!res.ok) throw new Error(`Claude ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const out = (data?.content ?? []).map((c: any) => c?.text ?? "").join("");
  console.log("[AI] Claude answer:", out.slice(0, 2000));
  let result: any = null;
  try { result = parseJsonLoose(out); } catch (err) { console.warn("[AI] แปลง JSON ไม่ได้:", err); }
  return { result, docText: input.text ?? "" };
}

async function extractWithGemini(input: { image?: { base64: string; mime: string }; text?: string }) {
  if (!GEMINI_API_KEY) throw new Error("ยังไม่ได้ตั้ง GEMINI_API_KEY");
  const content: unknown[] = [{ type: "text", text: input.text ? `${promptWithRef()}\n\nเอกสาร:\n"""\n${input.text}\n"""` : promptWithRef() }];
  if (input.image) content.push({ type: "image_url", image_url: { url: `data:${input.image.mime};base64,${input.image.base64}` } });
  const out = await openAiCompatChat("https://generativelanguage.googleapis.com/v1beta/openai", GEMINI_API_KEY, GEMINI_MODEL, content, true);
  console.log("[AI] Gemini answer:", out.slice(0, 2000));
  let result: any = null;
  try { result = parseJsonLoose(out); } catch (err) { console.warn("[AI] แปลง JSON ไม่ได้:", err); }
  return { result, docText: input.text ?? "" };
}

// AI บางครั้งตอบรูปแบบไม่ตรง เช่น เป็น array เลย หรือ order เดียว -> แปลงให้เป็นรายการ
function normalizeOrders(result: any): ExtractedOrder[] {
  if (!result) return [];
  if (Array.isArray(result)) return result;
  if (Array.isArray(result.orders)) return result.orders;
  if (result.order && typeof result.order === "object") return [result.order];
  if (Array.isArray(result.items)) return [result];
  return [];
}

// ตัวอ่านสำรอง (ไม่ใช้ AI): ใช้เมื่อ AI ตอบว่าไม่พบ แต่ข้อความมี "สูตร + ตัน" ชัดเจน
// ---------------------------------------------------------------------
//  ตัวเลขคำไทย / เลขไทย -> เลขอารบิก
//  "ยี่สิบเอ็ด เจ็ด สิบสี่ เรือใบ ห้าตัน" -> "21-7-14 เรือใบ 5ตัน"
//  แปลงเฉพาะที่เป็นสูตร (3 ตัวติดกัน) หรือจำนวนที่ตามด้วย ตัน/กระสอบ/ลูก
//  คำอื่น เช่น ชื่อร้าน "ร้อยเอ็ด" "สามพี่น้อง" ไม่แตะ
// ---------------------------------------------------------------------
const TH_DIGITS = "๐๑๒๓๔๕๖๗๘๙";
const TH_UNIT: Record<string, number> = { "ศูนย์": 0, "หนึ่ง": 1, "เอ็ด": 1, "สอง": 2, "ยี่": 2, "สาม": 3, "สี่": 4, "ห้า": 5, "หก": 6, "เจ็ด": 7, "แปด": 8, "เก้า": 9 };
const TH_NUM_WORD = "(?:ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่(?!ห้อ)|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย)+";
function thaiWordToNumber(w: string): number | null {
  const toks = w.match(/ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่(?!ห้อ)|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย|พัน/g);
  if (!toks || toks.join("") !== w) return null;
  if (toks.join("") === "ยี่เอ็ด") return 21; // ภาษาพูด
  let total = 0, cur = -1;
  for (const t of toks) {
    if (t === "พัน") { total += (cur < 0 ? 1 : cur) * 1000; cur = -1; }
    else if (t === "ร้อย") { total += (cur < 0 ? 1 : cur) * 100; cur = -1; }
    else if (t === "สิบ") { total += (cur < 0 ? 1 : cur) * 10; cur = -1; }
    else if (t === "ยี่") { cur = 2; }
    else { if (cur >= 0 && t !== "เอ็ด") return null; cur = TH_UNIT[t]; }
  }
  if (cur >= 0) total += cur;
  return total;
}
// ทะเบียนรถที่อ่านออกเสียง เช่น "สอเสือรอเรือ. เจ็ดศูนย์-3492 / เก้าสาม" -> "สร. 70-3492 / 93"
const TH_LETTER_NAMES: Record<string, string> = {
  "กอไก่": "ก", "ขอไข่": "ข", "คอควาย": "ค", "งองู": "ง", "จอจาน": "จ", "ฉอฉิ่ง": "ฉ", "ชอช้าง": "ช", "ซอโซ่": "ซ",
  "ญอหญิง": "ญ", "ดอเด็ก": "ด", "ตอเต่า": "ต", "ถอถุง": "ถ", "ทอทหาร": "ท", "นอหนู": "น", "บอใบไม้": "บ", "ปอปลา": "ป",
  "ผอผึ้ง": "ผ", "ฝอฝา": "ฝ", "พอพาน": "พ", "ฟอฟัน": "ฟ", "ภอสำเภา": "ภ", "มอม้า": "ม", "ยอยักษ์": "ย", "รอเรือ": "ร",
  "ลอลิง": "ล", "วอแหวน": "ว", "ศอศาลา": "ศ", "ษอฤๅษี": "ษ", "ษอฤาษี": "ษ", "สอเสือ": "ส", "หอหีบ": "ห", "ฬอจุฬา": "ฬ",
  "อออ่าง": "อ", "ฮอนกฮูก": "ฮ",
  // ตัวที่เสียงซ้ำ (พิมพ์ด้วยเสียงจะได้ตามเสียงอ่าน)
  "ฃอขวด": "ฃ", "ขอขวด": "ฃ", "ฅอคน": "ฅ", "คอคน": "ฅ", "ฆอระฆัง": "ฆ", "คอระฆัง": "ฆ", "ฌอเฌอ": "ฌ", "ชอเฌอ": "ฌ",
  "ฎอชฎา": "ฎ", "ดอชฎา": "ฎ", "ฏอปฏัก": "ฏ", "ตอปฏัก": "ฏ", "ฐอฐาน": "ฐ", "ทอฐาน": "ฐ", "ฑอมณโฑ": "ฑ", "ทอมณโฑ": "ฑ",
  "ฒอผู้เฒ่า": "ฒ", "ทอผู้เฒ่า": "ฒ", "ทอเฒ่า": "ฒ", "ณอเณร": "ณ", "นอเณร": "ณ", "ธอธง": "ธ", "ทอธง": "ธ",
  "สอศาลา": "ศ", "สอฤๅษี": "ษ", "สอฤาษี": "ษ", "สอรือสี": "ษ", "ลอจุฬา": "ฬ", "ภอสําเภา": "ภ", "พอสำเภา": "ภ"
};
const LETTER_NAME_RE = Object.keys(TH_LETTER_NAMES).sort((a, b) => b.length - a.length).join("|");
const DIGIT_WORD: Record<string, string> = { "ศูนย์": "0", "หนึ่ง": "1", "สอง": "2", "สาม": "3", "สี่": "4", "ห้า": "5", "หก": "6", "เจ็ด": "7", "แปด": "8", "เก้า": "9" };
const DIGIT_WORD_RE = "(?:ศูนย์|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า)";
const readDigits = (w: string) => w.replace(new RegExp(DIGIT_WORD_RE, "g"), (x) => DIGIT_WORD[x]);
// ชื่อตัวอักษรแบบเขียน เช่น "ก.ไก่" "ก ไก่" "กไก่" -> ก
const LETTER_WORD: Record<string, string> = {};
for (const [name, l] of Object.entries(TH_LETTER_NAMES)) if (name.startsWith(`${l}อ`)) LETTER_WORD[name.slice(l.length + 1)] = l;
const LETTER_WORD_RE = Object.keys(LETTER_WORD).sort((a, b) => b.length - a.length).join("|");
// ตัวเลขคำไทยในทะเบียน: อ่านทีละหลัก (เจ็ดศูนย์ = 70) หรืออ่านเป็นจำนวน (เจ็ดสิบ = 70, หนึ่งพันหนึ่งร้อยเจ็ดสิบเจ็ด = 1177)
const PNUM_TOKEN = "ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่(?!ห้อ)|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย|พัน";
const PNUM = `(?:${PNUM_TOKEN})+`;
function plateNumWord(w: string): string | null {
  const toks = w.match(new RegExp(PNUM_TOKEN, "g"));
  if (!toks || toks.join("") !== w) return null;
  if (toks.every((x) => x in DIGIT_WORD)) return readDigits(w); // อ่านทีละหลัก
  const n = thaiWordToNumber(w);
  return n == null ? null : String(n);
}
// คำตัวเลขที่ยาวพอจะเป็นทะเบียน (กันคำเดี่ยว ๆ เช่น "สอง" ในประโยคทั่วไป)
const plateWordOk = (w: string) => (w.match(new RegExp(PNUM_TOKEN, "g"))?.length ?? 0) >= 2;

function normPlateWords(text: string): string {
  let t = String(text || "").replace(/เเ/g, "แ");
  const conv = (w: string, force = false) => (force || plateWordOk(w)) ? (plateNumWord(w) ?? w) : w;
  // 1) ชื่อตัวอักษรแบบอ่านออกเสียง "สอเสือรอเรือ" -> สร
  //    ตัวถัดไปอาจพูดแค่คำท้าย เช่น "อออ่างใบไม้" (= อ.อ่าง บ.ใบไม้) -> อบ
  const PIECE = `${LETTER_NAME_RE}|${LETTER_WORD_RE}`;
  t = t.replace(new RegExp(`(?:${LETTER_NAME_RE})(?:\\s*(?:${PIECE})){0,2}(?:\\s*\\.)?`, "g"), (all) => {
    const letters = all.match(new RegExp(PIECE, "g"))!.map((x) => TH_LETTER_NAMES[x.trim()] ?? LETTER_WORD[x.trim()] ?? "").join("");
    return /\.\s*$/.test(all) ? `${letters}.` : ` ${letters} `;
  });
  // 2) ชื่อตัวอักษรแบบเขียน "ก.ไก่ ข.ไข่" / "กไก่" -> ก ข
  t = t.replace(new RegExp(`([ก-ฮ])\\s*\\.?\\s*(${LETTER_WORD_RE})(?![ก-๙])`, "g"), (all, l, w) => LETTER_WORD[w] === l ? ` ${l} ` : all);
  // ตัวอักษรเดี่ยวที่วางห่างกัน "ก ข" -> "กข"
  for (let i = 0; i < 2; i++) t = t.replace(/(?<![ก-๙])([ก-ฮ]{1,2})\s+([ก-ฮ])(?![ก-๙])/g, "$1$2");
  // 3) คำพูดแทนเครื่องหมาย: "ขีด" = -, "ทับ"/"พ่วง"/"หาง" = /
  const NUMEND = `(?:\\d|${PNUM_TOKEN})`;
  t = t.replace(new RegExp(`(?<=${NUMEND})\\s*ขีด\\s*(?=${NUMEND})`, "g"), "-");
  t = t.replace(new RegExp(`(?<=${NUMEND})\\s*(?:ทับ|ลูกพ่วง|พ่วง|หาง)\\s*(?=${NUMEND})`, "g"), " / ");
  // 4) ตัวเลขคำไทยในตำแหน่งทะเบียน
  t = t.replace(new RegExp(`(${PNUM})(?=\\s*[-–])`, "g"), (_, w) => conv(w, true));            // หน้า "-"
  t = t.replace(new RegExp(`(?<=[-–\\/,]\\s*)(${PNUM})`, "g"), (_, w) => conv(w, true));       // หลัง - / ,
  // เลขปนคำหลัง - / , เช่น "/2 สี่" -> "/24", "-56 สองสาม" -> "-5623"
  t = t.replace(new RegExp(`(?<=[-–\\/,]\\s*)((?:\\d|${DIGIT_WORD_RE})(?:\\s*(?:\\d|${DIGIT_WORD_RE})){1,3})(?![\\d]|${DIGIT_WORD_RE}|\\s*(?:ตัน|กระสอบ|ลูก))`, "g"),
    (all, run: string) => /[ก-๙]/.test(run) ? readDigits(run.replace(/\s+/g, "")) : all);
  t = t.replace(new RegExp(`(?<=(?:^|[\\s(\\d])[ก-ฮ]{1,3}\\.?\\s*)(${PNUM})`, "g"), (_, w) => conv(w)); // หลังตัวอักษร
  t = t.replace(new RegExp(`(?<=(?:ทะเบียน|รถ)\\s*)(${PNUM})`, "g"), (_, w) => conv(w));       // หลังคำว่าทะเบียน/รถ
  // ตัวเลขชุดที่ 2 ที่ตามหลังตัวเลขในทะเบียน เช่น "11 เจ็ดสิบเจ็ด"
  t = t.replace(new RegExp(`(?<=(?:^|[\\s(\\d])[ก-ฮ]{1,3}\\.?\\s*\\d{1,2}\\s+)(${PNUM})`, "g"), (_, w) => conv(w, true));
  t = t.replace(new RegExp(`(?<=\\d{1,2}-\\d{2}\\s+)(${PNUM})`, "g"), (_, w) => conv(w, true));
  // 5) รถเก๋ง/กระบะ: เลขหน้าตัวอักษร "เก้า กฒ 1177" -> "9กฒ 1177"
  t = t.replace(new RegExp(`(${DIGIT_WORD_RE})\\s*(?=(?!${DIGIT_WORD_RE})[ก-ฮ]{1,2}\\s+\\d)`, "g"), (_, w) => ` ${readDigits(w)}`);
  t = t.replace(/(?<![ก-๙\d])(\d)\s+([ก-ฮ]{1,2})\s*(?=\d)/g, "$1$2 ");
  // 6) เลขอ่านเป็นคู่ "กฒ 11 77" -> "กฒ 1177", "70-34 92" -> "70-3492"
  t = t.replace(/(?<=(?:^|[\s(]|\d)[ก-ฮ]{1,2}\s+)(\d{1,2})\s+(\d{2})(?![\d\-.])/g, "$1$2");
  t = t.replace(/(?<![\d\-–.])(\d{2})\s*-\s*(\d{2})\s+(\d{2})(?![\d\-.]|\s*(?:ตัน|ton|กระสอบ))/gi, "$1-$2$3");
  return t;
}

// ข้อความจากการพิมพ์ด้วยเสียง/พิมพ์ติดกัน: เว้นวรรคหน้าคำสำคัญ และระหว่างตัวเลขกับตัวหนังสือ
function splitGlued(text: string): string {
  return String(text || "")
    .replace(/(?<=[ก-๙a-z])(ทะเบียน|หมายเหตุ|ออกบิล|ลงบิล|บิลวันที่)/gi, " $1")
    .replace(/(?<=\d)(?=[ก-ฮเแโใไ])(?![ก-ฮ]{1,2}\s*\d)/g, " ") // ไม่แยก "9กฒ 1177"
    .replace(/(ทะเบียน(?:รถ)?|(?<!ทะเบียน)รถ)(?=\d|[ก-ฮ]{1,2}\s*\d)/g, "$1 ")   // "ทะเบียน9กฒ1177" -> "ทะเบียน 9กฒ1177"
    .replace(/(?<=[ก-ฮ]{3,}|[ะ-ฺ็-๎][ก-ฮ]?|[ก-ฮ][ะ-ฺ็-๎]+)(?=\d)/g, " ")  // "หัววัว20" -> "หัววัว 20" (ไม่แยก "กฒ1177")
    .replace(/(?<=(?:^|[^ก-๙])\d?[ก-ฮ]{1,2})(?=\d{1,4}(?!\d))/g, " ");     // "9กฒ1177" -> "9กฒ 1177"
}
const UNIT_ONLY = "(ศูนย์|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า)";

// ---------------------------------------------------------------------
//  ข้อความจากคีย์บอร์ดพูด: ไม่มีเว้นวรรคเลย เช่น
//  "สอเสือรอเรือเจ็ดสิบขีดสามสี่เก้าสองทับเก้าสามสิบห้าสิบห้าสิบห้าหัววัวยี่สิบตันร้าน"
//  แยกตัวเลขคำไทยที่ติดกันออกเป็นสูตร โดยลองทุกวิธีตัดคำ แล้วเลือกแบบที่เป็นสูตรปุ๋ยจริงที่สุด
// ---------------------------------------------------------------------
const KNOWN_FORMULAS = new Set([
  "15-15-15", "16-16-16", "16-16-8", "16-20-0", "16-8-8", "46-0-0", "21-0-0", "0-0-60", "0-0-50", "13-13-21", "8-24-24",
  "21-7-14", "15-7-18", "18-46-0", "20-8-20", "25-7-7", "27-12-6", "30-0-0", "16-11-14", "15-15-6", "13-0-46", "18-12-6",
  "20-10-12", "14-14-21", "9-24-24", "12-12-17", "16-12-8", "24-7-7", "26-0-0", "18-4-5", "15-0-0", "12-24-12", "18-8-8",
  "20-20-0", "16-16-12", "17-17-17", "13-13-13", "19-19-19", "20-20-20", "21-4-21", "22-11-11", "18-18-18", "14-7-35",
]);
const NPK_COMMON = new Set([0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 25, 26, 27, 28, 30, 35, 46, 50, 60]);
const NUM_TOKEN_RE = /ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่(?!ห้อ)|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย|พัน/g;
const UNIT_SET = new Set(["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"]);
// ตัวเลข 0-99 จากคำ (ตามไวยากรณ์): หลักหน่วยหลังสิบห้ามเป็น "ศูนย์"
function wordNum(toks: string[]): number | null {
  const w = toks.join("");
  if (w === "ยี่เอ็ด") return 21;
  if (toks.length === 1 && UNIT_SET.has(toks[0])) return TH_UNIT[toks[0]];
  const i = toks.indexOf("สิบ");
  if (i < 0 || toks.lastIndexOf("สิบ") !== i || i > 1) return null;
  let tens = 1;
  if (i === 1) { if (toks[0] === "ยี่") tens = 2; else if (UNIT_SET.has(toks[0]) && !["ศูนย์", "หนึ่ง", "สอง"].includes(toks[0])) tens = TH_UNIT[toks[0]]; else return null; }
  const rest = toks.slice(i + 1);
  if (rest.length > 1) return null;
  if (!rest.length) return tens * 10;
  if (rest[0] === "เอ็ด") return tens * 10 + 1;
  if (!UNIT_SET.has(rest[0]) || rest[0] === "ศูนย์" || rest[0] === "หนึ่ง") return null;
  return tens * 10 + TH_UNIT[rest[0]];
}
function formulaScore(n: number[], allSingle: boolean): number {
  const key = n.join("-");
  if (KNOWN_FORMULAS.has(key)) return 100;
  if (allSingle) return -1;                        // "สามสี่เก้า" = เลขทะเบียน ไม่ใช่สูตร
  const sum = n[0] + n[1] + n[2];
  if (!n.every((x) => NPK_COMMON.has(x)) || sum < 20 || sum > 75) return -1;
  return 50;
}
// แบ่ง tokens เป็นตัวเลข k ตัว ทุกแบบที่เป็นไปได้
function* splitNums(toks: string[], k: number): Generator<{ n: number[]; single: boolean[] }> {
  if (k === 0) { if (!toks.length) yield { n: [], single: [] }; return; }
  for (let len = 1; len <= Math.min(4, toks.length); len++) {
    const v = wordNum(toks.slice(0, len));
    if (v == null || v > 64) continue;
    for (const r of splitNums(toks.slice(len), k - 1)) yield { n: [v, ...r.n], single: [len === 1, ...r.single] };
  }
}
function segmentGluedFormulas(text: string): string {
  // คำตัวเลขติดกันตั้งแต่ 3 คำ
  return text.replace(new RegExp(`(?:${NUM_TOKEN_RE.source}){3,}`, "g"), (run, offset: number, whole: string) => {
    const toks = run.match(NUM_TOKEN_RE) ?? [];
    const qtyAfter = /^\s*(?:ตัน|กระสอบ|ลูก)/.test(whole.slice(offset + run.length));
    let best: { score: number; out: string } | null = null;
    for (let p = 0; p <= toks.length - 3; p++) {
      const prefix = toks.slice(0, p);
      if (prefix.length && !prefix.every((x) => UNIT_SET.has(x)) && wordNum(prefix) == null && thaiWordToNumber(prefix.join("")) == null) continue;
      for (let q = 0; q <= (qtyAfter ? Math.min(4, toks.length - p - 3) : 0); q++) {
        const mid = toks.slice(p, toks.length - q);
        const qty = toks.slice(toks.length - q);
        const qv = q ? thaiWordToNumber(qty.join("")) : null;
        if (q && qv == null) continue;
        for (const r of splitNums(mid, 3)) {
          const sc = formulaScore(r.n, r.single.every(Boolean)) - p * 0.5 - q * 0.5;
          if (sc < 0) continue;
          if (!best || sc > best.score) {
            const pre = prefix.length ? (prefix.every((x) => UNIT_SET.has(x)) ? readDigits(prefix.join("")) : prefix.join("")) : "";
            best = { score: sc, out: `${pre ? `${pre} ` : " "}${r.n.join("-")}${q ? ` ${qv}` : ""} ` };
          }
        }
      }
    }
    return best ? best.out : run;
  }).replace(
    // ตัวเลขสูตรที่คีย์บอร์ดพูดพิมพ์ติดกัน เช่น "4600กระต่าย" "151515 หัววัว" -> ใช้เฉพาะสูตรที่รู้จัก
    /(?<![\d\-.\/,ก-ฮ])(?<!(?:ราคา|ละ|@|=|x|×|\*)\s*)(\d{4,6})(?=\s*[ก-๙a-z])(?!\s*(?:บาท|บ\.|\.-))/gi,
    (all, d: string) => {
      const hits: string[] = [];
      for (let i = 1; i <= 2; i++) for (let j = 1; j <= 2; j++) {
        const a = d.slice(0, i), b = d.slice(i, i + j), c = d.slice(i + j);
        if (!c || c.length > 2 || [a, b, c].some((x) => x.length > 1 && x[0] === "0")) continue;
        const key = `${Number(a)}-${Number(b)}-${Number(c)}`;
        if (KNOWN_FORMULAS.has(key)) hits.push(key);
      }
      return hits.length === 1 ? `${hits[0]} ` : all;
    },
  );
}

function normThaiNumbers(text: string): string {
  let t = String(text || "").replace(/[๐-๙]/g, (c) => String(TH_DIGITS.indexOf(c)))
    // คำเชื่อมที่พูดนำ: "ยี่ห้อหัววัว" "จำนวนยี่สิบตัน" "ปุ๋ยสิบห้าขีด..." -> ตัดคำนำออก เหลือเว้นวรรคแทน
    .replace(/ยี่ห้อ|จำนวน/g, " ")
    .replace(/(?:ปุ๋ย)?สูตร|ปุ๋ย(?=\s*(?:\d|ศูนย์|หนึ่ง|สอง|ยี่สิบ|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ))/g, " ");
  t = splitGlued(normPlateWords(splitGlued(segmentGluedFormulas(t))));
  // สูตรที่ 2 ตัวหลังพูดติดกัน เช่น "46 ศูนย์ศูนย์" -> "46 ศูนย์ ศูนย์"
  t = t.replace(new RegExp(`(?<=(?:^|[\\s])(?:\\d{1,2}|${TH_NUM_WORD})[\\s\\-.]+)${UNIT_ONLY}${UNIT_ONLY}(?=[\\s\\-.]|$)`, "g"), "$1 $2");
  // สูตร: 3 ตัวเลข (คำไทยอย่างน้อย 1 ตัว) คั่นด้วยเว้นวรรค/ขีด/จุด
  // รอบแรกหาแบบคำล้วน ("สิบห้า สิบห้า สิบห้า") ก่อน กันไปจับเลขทะเบียนข้างหน้ามาปน
  for (const W of [`(${TH_NUM_WORD})`, `(${TH_NUM_WORD}|\\d{1,2})`]) {
    const formula = new RegExp(`(?<![ก-๙\\d])${W}[\\s\\-–.]+${W}[\\s\\-–.]+${W}(?![\\d])`, "g");
    t = t.replace(formula, (all, a, b, c) => {
      if (![a, b, c].some((x) => /[ก-๙]/.test(x))) return all;
      const n = [a, b, c].map((x) => /^\d+$/.test(x) ? Number(x) : thaiWordToNumber(x));
      if (n.some((x) => x == null || x > 64)) return all;
      return `${n[0]}-${n[1]}-${n[2]}`;
    });
  }
  // จำนวน: "ห้าตัน" "สิบ ตัน" "ยี่สิบกระสอบ"
  // คีย์บอร์ดพูด: "หัววัวยี่สิบตัน" -> "หัววัว 20 ตัน" (ใช้ส่วนท้ายที่เป็นตัวเลขได้ยาวที่สุด)
  t = t.replace(new RegExp(`(${TH_NUM_WORD})\\s*(?=ตัน|กระสอบ|ลูก)`, "g"), (all, w: string) => {
    const toks = w.match(NUM_TOKEN_RE) ?? [];
    for (let i = 0; i < toks.length; i++) {
      const n = thaiWordToNumber(toks.slice(i).join(""));
      if (n != null) return `${toks.slice(0, i).join("")} ${n} `;
    }
    return all;
  });
  return t;
}
// สูตรที่เขียนเป็นคำไทย ถือว่าเป็นออเดอร์แน่นอน (แม้ไม่บอกจำนวน บอทจะถามเอง)
const thaiFormulaWritten = (t: string) => normThaiNumbers(t) !== t && ORDER_TEXT_HINT_RE.test(normThaiNumbers(t));
const ORDER_TEXT_HINT_RE = /\d{1,2}\s*-\s*\d{1,2}\s*-\s*\d{1,2}/;

// สูตรที่เขียนด้วยจุด/ขีดยาว/ทับ เช่น 15.15.15, 21–7–14, 16/20/0 → แปลงเป็น 15-15-15 ก่อนอ่าน
function normFormulaSep(text: string): string {
  return String(text || "").replace(
    /(?<![\d.\-–—\/])(\d{1,2})\s*[.\-–—_\/]\s*(\d{1,2})\s*[.\-–—_\/]\s*(\d{1,2})(?![\d]|[.\-–—\/]\d)/g,
    "$1-$2-$3",
  ).replace(
    // เว้นวรรคแทนขีด เช่น "15 15 15 ศักดิ์สยาม 15 ตัน" -> "15-15-15 ศักดิ์สยาม 15 ตัน"
    // ต้องมีจำนวน/ยี่ห้อตามหลังในบรรทัดเดียวกัน และค่าต้องเป็นสูตรปุ๋ยได้จริง (กันเลขอื่นปน)
    /(?<![\d.\-–—\/:,])(\d{1,2})[ \t]+(\d{1,2})[ \t]+(\d{1,2})(?![\d.:\/])(?=[ \t]*(?:[^\d\n]{0,25}?[ \t]*[=:]?[ \t]*\d|[ \t]*(?:ตัน|ton)))/gi,
    (all, a, b, c) => {
      const n = [Number(a), Number(b), Number(c)];
      const sum = n[0] + n[1] + n[2];
      return n.every((x) => x <= 64) && sum >= 10 && sum <= 75 ? `${a}-${b}-${c}` : all;
    },
  );
}

// ตัดคำบอกเวลา/คำเชื่อมที่ติดมากับชื่อร้าน เช่น "เกษตรกิจวันนี้" -> "เกษตรกิจ"
function cleanShopName(name: string | null): string | null {
  if (!name) return name;
  const t = String(name).replace(/เเ/g, "แ")
    .replace(/^(?:ซับ|ซัพ|ทรัพ(?!ย์))(?=[ก-๙])/, "ทรัพย์") // พิมพ์ด้วยเสียง: ซับไพบูลย์ = ทรัพย์ไพบูลย์
    .replace(/(?:ส่ง|รับ|ลง)?\s*(?:วันนี้|พรุ่งนี้|มะรืน(?:นี้)?|เมื่อวาน(?:ซืน)?|\d{1,2}\s*วัน(?:ก่อน|ที่แล้ว)?|(?:วัน)?(?:อาทิตย์|จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์|เสาร์)\s*(?:ที่\s*(?:แล้ว|แล้|เล้ว|เล้)|ก่อน|ที่ผ่านมา|นี้|หน้า)?)\s*$/, "")
    .replace(/\s*(?:ออกบิล|ลงบิล|บิล)\s*$/, "")
    .replace(/^(?:ส่ง|ร้าน)\s*/, "")
    .trim();
  return t || null;
}
// "ตัน" ไม่บังคับ เช่น "13-13-21 2" ก็อ่านได้
const ITEM_RE = /(?<!\d)(\d{1,2})\s*-\s*(\d{1,2})\s*-\s*(\d{1,2})(?!\d)\s*([^\d\s=:]{0,20})\s*[=:]?\s*(\d+(?:\.\d+)?)(?![\d:])\s*(?:ตัน|ton)?/gi;
function heuristicParse(text: string): ExtractedOrder[] {
  // ตัดเบอร์โทร (0935133943 / 084-1412929 / 08x-xxx-xxxx)
  const clean = normFormulaSep(normThaiNumbers(text)).replace(/(?<!\d)0\d{1,2}[-\s]?\d{3}[-\s]?\d{3,4}(?!\d)/g, " ").replace(/โทร\.?/g, " ");
  const items: { formula: string; brand: string; qty_tons: number }[] = [];
  let lastEnd = 0;
  let m: RegExpExecArray | null;
  ITEM_RE.lastIndex = 0;
  while ((m = ITEM_RE.exec(clean))) {
    // เลขหลังสูตรที่ไม่ใช่ตัน (เช่น ราคา 18800) -> ไม่เอามาเป็นจำนวน
    const q = Number(m[5]);
    items.push({ formula: `${m[1]}-${m[2]}-${m[3]}`, brand: (m[4] || "").trim(), qty_tons: q > MAX_TONS ? 0 : q });
    lastEnd = ITEM_RE.lastIndex;
  }
  if (!items.length) {
    // ไม่มีจำนวน เช่น "21-7-14 เรือใบ เกษตรกิจ" -> จำนวน 0 แล้วให้บอทถามเอง
    const NOQ = /(?<!\d)(\d{1,2})\s*-\s*(\d{1,2})\s*-\s*(\d{1,2})(?!\d)[ \t]*([^\d\s=:]{0,20})/g;
    while ((m = NOQ.exec(clean))) {
      items.push({ formula: `${m[1]}-${m[2]}-${m[3]}`, brand: (m[4] || "").trim(), qty_tons: 0 });
      lastEnd = NOQ.lastIndex;
    }
  }
  if (!items.length) return [];
  // ยี่ห้อที่เขียนไว้หน้าสูตรแรก เช่น "ไวกิ้ง21-7-14"
  const firstIdx = clean.search(/\d{1,2}\s*-\s*\d{1,2}\s*-\s*\d{1,2}/);
  const before = clean.slice(Math.max(0, firstIdx - 20), firstIdx).trim().split(/\s+/).pop() ?? "";
  // คำหน้าสูตรแรก: ถ้าเป็นยี่ห้อที่รู้จัก -> ยี่ห้อ, ถ้าไม่ใช่ -> อาจเป็นชื่อร้าน (เช่น "สามพี่น้อง 15-15-15 10 ตัน")
  let shopBefore: string | null = null;
  if (!items[0].brand && before && !/\d/.test(before) && !/^(คัน|ร้าน|รถ|ทะเบียน|สูตร|ปุ๋ย|ตัน|วันนี้|เมื่อวาน|ส่ง)$/.test(before)) {
    const isBrand = brandFromKeyword(before) || KNOWN_BRANDS.some((b) => before.toLowerCase().startsWith(b.toLowerCase()));
    if (isBrand) items[0].brand = before; else shopBefore = before.replace(/^ร้าน/, "");
  }
  let plates = plateDigits(clean.slice(0, firstIdx > 0 ? firstIdx : clean.length));
  // ทะเบียนอยู่หลังรายการ เช่น "46-0-0 กระต่าย ทะเบียน สร 70-3492"
  if (!plates.length) plates = plateDigits(clean.replace(/\d{1,2}-\d{1,2}-\d{1,2}/g, " "));
  const prefix = clean.match(/(อบ|ยศ|สร|รอ|ศก|บร|กส|มค|ขก|อด|นม)\.?\s*\d{1,2}-\d{3,4}/)?.[1]
    ?? clean.match(/(?:^|[\s(])([ก-ฮ]{1,3})\.\s*\d{1,2}-\d{3,4}/)?.[1]; // ตัวย่อจังหวัดอื่น ๆ ที่มีจุด เช่น "มห."
  // ชื่อร้าน = คำที่เหลือหลังรายการสุดท้าย
  const tail = (clean.slice(lastEnd)
    // ตัดทะเบียนรถที่อยู่หลังรายการ เช่น "ทะเบียน สร. 70-3492 / 93 ร้านX"
    .replace(/(?:ทะเบียน|รถ)?\s*(?:[ก-ฮ]{1,3}\.?\s*)?\d{1,2}-\d{3,4}(?:\s*[,/]\s*\d{2,4}(?!\s*-))*/g, "\n").split("\n").map((l) => l.trim()).find((l) => l && !/^[\s,.\-]+$/.test(l)) ?? "")
    .replace(/^[\s,.\-]+/, "");
  const own = /^(หมายเหตุ\s*:?\s*)?ร้าน\s*$/.test(tail) || /^หมายเหตุ\s*:?\s*ร้าน\s*$/.test(tail);
  const shop = own ? null : cleanShopName(tail.replace(/^(หมายเหตุ\s*:?\s*)/, "").replace(/^ร้าน\s*/, "").trim() || shopBefore || null);
  return [{
    supplier: null, order_no: null,
    customer_shop: shop, is_own_shop: own, owner_unsure: !own && !shop,
    plates: plates.map((p, i) => (i === 0 && prefix ? `${prefix}.${p}` : p)),
    items, bill_date: null,
  }];
}

let lastDocText = "";
// วันที่ของข้อความที่ส่งมา (ตามเวลาไทย) ใช้เป็นจุดอ้างอิง เช่น "เมื่อวาน" "เสาร์ที่แล้ว"
let msgRefDate = "";
const TH_WEEKDAYS = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
function promptWithRef(): string {
  const ref = msgRefDate || todayInBangkok();
  return `${EXTRACT_PROMPT}\n\nวันที่ส่งข้อความนี้: ${ref} (วัน${TH_WEEKDAYS[weekdayOf(ref)]}) ` +
    `ถ้าเอกสารเขียนวันแบบ "วันนี้" "เมื่อวาน" "เสาร์ที่แล้ว" ให้คำนวณ bill_date จากวันที่นี้ ถ้าไม่มีวันที่เลยให้ bill_date = null`;
}

// หาวันที่จากคำบอกเวลาในข้อความ เทียบกับวันที่ส่ง (ref)
//   ย้อนหลัง: วันนี้ / เมื่อวาน / เมื่อวานซืน / 3 วันก่อน / เสาร์ที่แล้ว / วันอังคารก่อน
//   ล่วงหน้า (ใช้กับวันครบกำหนด): พรุ่งนี้ / มะรืน / ศุกร์นี้ / ศุกร์หน้า
const WD_RE = "(?:วัน)?(อาทิตย์|จันทร์|อังคาร|พุธ|พฤหัสบดี|พฤหัส|ศุกร์|เสาร์)";
const wdIndex = (w: string) => TH_WEEKDAYS.findIndex((x) => x.startsWith(w));
function relativeDate(text: string, ref: string, future = false): string | null {
  const t = String(text || "").replace(/เเ/g, "แ").replace(/\s+/g, " ").trim();
  if (!future) {
    if (/เมื่อวานซืน/.test(t)) return addDaysIso(ref, -2);
    if (/เมื่อวาน/.test(t)) return addDaysIso(ref, -1);
    const ago = t.match(/(\d{1,2})\s*วัน\s*(?:ก่อน|ที่แล้ว|ที่แล้|ที่ผ่านมา)/);
    if (ago) return addDaysIso(ref, -Number(ago[1]));
    const wd = t.match(new RegExp(`${WD_RE}\\s*(?:ที่\\s*(?:แล้ว|แล้|เล้ว|เล้)|ก่อน|ที่ผ่านมา)`));
    if (wd) {
      let back = (weekdayOf(ref) - wdIndex(wd[1]) + 7) % 7;
      if (back === 0) back = 7; // "เสาร์ที่แล้ว" ที่พูดในวันเสาร์ = 7 วันก่อน
      return addDaysIso(ref, -back);
    }
    if (/วันนี้/.test(t)) return ref;
    return null;
  }
  if (/^(?:วัน)?มะรืน(?:นี้)?$/.test(t)) return addDaysIso(ref, 2);
  if (/^(?:วัน)?พรุ่งนี้$/.test(t)) return addDaysIso(ref, 1);
  if (/^(?:วันนี้|นี้)$/.test(t)) return ref;
  const wd = t.match(new RegExp(`^${WD_RE}\\s*(นี้|หน้า)$`));
  if (wd) {
    const target = wdIndex(wd[1]);
    let ahead = (target - weekdayOf(ref) + 7) % 7;
    if (wd[2] === "หน้า") {
      if (ahead === 0) ahead = 7;
      const dow = (d: number) => (d + 6) % 7; // จันทร์=0 ... อาทิตย์=6
      if (dow(weekdayOf(ref)) + ahead <= 6) ahead += 7; // ยังอยู่สัปดาห์นี้ -> เลื่อนไปสัปดาห์หน้า
    }
    return addDaysIso(ref, ahead);
  }
  return null;
} // ข้อความที่ AI อ่านได้ล่าสุด (ไว้โชว์ตอนหาออเดอร์ไม่เจอ)

async function extractOrders(input: { image?: { base64: string; mime: string }; text?: string }): Promise<ExtractedOrder[]> {
  const run = (p: string) =>
    p === "claude" ? extractWithClaude(input) : p === "gemini" ? extractWithGemini(input) : extractWithTyphoon(input);
  let out: { result: any; docText: string };
  try {
    out = await run(AI_PROVIDER);
  } catch (err) {
    if (!AI_FALLBACK || AI_FALLBACK === AI_PROVIDER) throw err;
    console.warn(`AI หลัก (${AI_PROVIDER}) ใช้ไม่ได้ ใช้ตัวสำรอง ${AI_FALLBACK}:`, err);
    out = await run(AI_FALLBACK);
  }
  lastDocText = out.docText || input.text || "";
  let orders = normalizeOrders(out.result).filter((o) => Array.isArray(o?.items) && o.items.length);
  if (!orders.length && lastDocText) {
    orders = heuristicParse(lastDocText);
    if (orders.length) console.log("[AI] ใช้ตัวอ่านสำรอง:", JSON.stringify(orders));
  }
  return orders;
}

// ---------------------------------------------------------------------
//  ข้อมูลร้านเก่า: ชื่อร้าน / ทะเบียน / ราคาล่าสุด / วันเครดิต
// ---------------------------------------------------------------------
type ShopHistory = {
  name: string;
  count: number;
  plates: Set<string>;
  creditDays: number[];
  lastPrice: Map<string, { price: number; date: string }>; // key: formula|brand
};

const normBrand = (s: string) => String(s || "").trim().toLowerCase().replace(/\s+/g, "");
const priceKey = (formula: string, brand: string) => `${String(formula).trim()}|${normBrand(brand)}`;
// ดึงเลขทะเบียน: "70-5623,5624" -> 70-5623, 70-5624   "70-4606/07" -> 70-4606, 70-4607
const plateDigits = (s: string): string[] => {
  const out: string[] = [];
  for (const m of String(s ?? "").matchAll(/(\d{1,2})-(\d{3,4})((?:\s*[,/]\s*\d{2,4}(?!\s*-))*)/g)) {
    out.push(`${m[1]}-${m[2]}`);
    for (const extra of (m[3] ?? "").split(/[,/]/).map((x) => x.trim()).filter(Boolean)) {
      const full = extra.length < m[2].length ? m[2].slice(0, m[2].length - extra.length) + extra : extra;
      out.push(`${m[1]}-${full}`);
    }
  }
  // ทะเบียนแบบตัวอักษร (รถเก๋ง/กระบะ) เช่น "9กฒ 1177", "1กข 234", "ทะเบียน กข 1234"
  const str = String(s ?? "");
  for (const m of str.matchAll(/(?<![ก-๙\d])(\d)\s*([ก-ฮ]{1,2})\s*(\d{1,4})(?![\d\-])/g)) out.push(`${m[1]}${m[2]} ${m[3]}`);
  for (const m of str.matchAll(/(?:ทะเบียน(?:รถ)?|(?<!ทะเบียน)รถ)\s*(?!รถ)([ก-ฮ]{2})\.?\s*(\d{1,4})(?![\d\-])/g)) out.push(`${m[1]} ${m[2]}`);
  return [...new Set(out)];
};

// ชื่อย่อร้านที่ระบบจำได้ เช่น "กิจ" -> "บริษัท เกษตรกิจ จำกัด" (ตาราง line_shop_aliases)
const SHOP_ALIAS_TABLE = "line_shop_aliases";
let shopAliases = new Map<string, string>();

async function loadShopAliases() {
  const { data, error } = await admin.from(SHOP_ALIAS_TABLE).select("alias, shop_name");
  if (error) { console.warn(`อ่านตาราง ${SHOP_ALIAS_TABLE} ไม่สำเร็จ:`, error.message); return; }
  shopAliases = new Map((data ?? []).map((r: any) => [String(r.alias), String(r.shop_name)]));
}

// จำชื่อย่อ เมื่อบิลถูกบันทึกจริง (คนตรวจแล้ว) และชื่อในเอกสารไม่ตรงกับชื่อร้านเต็ม
async function rememberShopAlias(raw: string | null, shopName: string | null, by: string | null) {
  const alias = normShop(raw || "");
  if (!alias || !shopName || alias === normShop(shopName)) return;
  const { error } = await admin.from(SHOP_ALIAS_TABLE).upsert({ alias, shop_name: shopName, created_by: by, updated_at: new Date().toISOString() });
  if (error) console.warn("จำชื่อย่อร้านไม่สำเร็จ:", error.message);
}

async function loadShopHistory(): Promise<Map<string, ShopHistory>> {
  await loadShopAliases();
  const { data, error } = await admin.from(TABLE_NAME).select("shop_name, plate, bill_date, due_date, products, created_at");
  if (error) throw new Error(`อ่านข้อมูลร้านไม่สำเร็จ: ${error.message}`);
  const map = new Map<string, ShopHistory>();
  const rows = (data ?? []).slice().sort((a: any, b: any) =>
    String(a.bill_date || a.created_at || "").localeCompare(String(b.bill_date || b.created_at || "")));
  for (const r of rows as any[]) {
    const name = String(r.shop_name || "").trim();
    if (!name) continue;
    const h: ShopHistory = map.get(name) ?? { name, count: 0, plates: new Set<string>(), creditDays: [] as number[], lastPrice: new Map() };
    h.count++;
    plateDigits(r.plate).forEach((p) => h.plates.add(p));
    if (r.bill_date && r.due_date) {
      const d = diffDays(String(r.bill_date).slice(0, 10), String(r.due_date).slice(0, 10));
      if (Number.isFinite(d) && d >= 0 && d <= 365) h.creditDays.push(d);
    }
    for (const p of Array.isArray(r.products) ? r.products : []) {
      const price = Number(p?.price || 0);
      if (price > 0 && p?.formula) {
        h.lastPrice.set(priceKey(p.formula, p.note || ""), { price, date: String(r.bill_date || "") });
        h.lastPrice.set(priceKey(p.formula, ""), { price, date: String(r.bill_date || "") }); // สำรอง: ไม่สนยี่ห้อ
      }
    }
    map.set(name, h);
  }
  // ทะเบียนจากร่างที่ยังไม่เข้าเว็บ (รอตรวจ ฯลฯ) ช่วยหาร้านได้แม่นขึ้น
  const { data: drafts } = await admin.from(DRAFT_TABLE).select("shop_name, plate, kind, step")
    .eq("kind", "customer").neq("step", "cancelled").not("shop_name", "is", null).limit(1000);
  for (const r of (drafts ?? []) as any[]) {
    const name = String(r.shop_name || "").trim();
    if (!name) continue;
    const h: ShopHistory = map.get(name) ?? { name, count: 0, plates: new Set<string>(), creditDays: [] as number[], lastPrice: new Map() };
    plateDigits(r.plate).forEach((p) => h.plates.add(p));
    map.set(name, h);
  }
  return map;
}

function typicalCredit(h: ShopHistory | undefined): number {
  if (!h || !h.creditDays.length) return DEFAULT_CREDIT_DAYS;
  const recent = h.creditDays.slice(-5).sort((a, b) => a - b);
  return recent[Math.floor(recent.length / 2)];
}

// ---------------------------------------------------------------------
//  หาชื่อร้านที่ใกล้เคียงที่สุด
// ---------------------------------------------------------------------
const SHOP_NOISE = /(ร้าน|หจก\.?|บจก\.?|บริษัท|จำกัด|\(มหาชน\)|ห้างหุ้นส่วน|สาขา|\.{2,}|…)/g;
const normShop = (s: string) => String(s || "").replace(SHOP_NOISE, "").replace(/[\s.\-_,()]/g, "").toLowerCase();

function bigrams(s: string): string[] {
  const chars = [...s];
  if (chars.length < 2) return chars;
  const out: string[] = [];
  for (let i = 0; i < chars.length - 1; i++) out.push(chars[i] + chars[i + 1]);
  return out;
}

function dice(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a);
  const B = bigrams(b);
  const pool = new Map<string, number>();
  B.forEach((g) => pool.set(g, (pool.get(g) ?? 0) + 1));
  let hit = 0;
  for (const g of A) {
    const n = pool.get(g) ?? 0;
    if (n > 0) { hit++; pool.set(g, n - 1); }
  }
  return (2 * hit) / (A.length + B.length);
}

function isOwnShop(name: string | null | undefined): boolean {
  const n = normShop(name || "");
  return !!n && OWN_SHOP_NAMES.some((own) => {
    const o = normShop(own);
    return n === o || (n.length >= 4 && (o.startsWith(n) || n.startsWith(o)));
  });
}

// เลือกร้านให้อัตโนมัติเฉพาะตอนที่มั่นใจ: คะแนนถึงเกณฑ์ และทิ้งห่างอันดับ 2 พอสมควร
function pickShop(candidates: ShopCandidate[]): ShopCandidate | null {
  const [best, second] = candidates;
  if (!best || best.score < SHOP_AUTO_PICK) return null;
  if (second && best.score - second.score < 0.1 && best.score < 0.95) return null; // สูสี ให้คนเลือก
  return best;
}

function matchShops(raw: string | null, plates: string[], history: Map<string, ShopHistory>): ShopCandidate[] {
  const q = normShop(raw || "");
  const remembered = q ? shopAliases.get(q) : undefined; // เคยบันทึกชื่อย่อนี้ไว้แล้ว
  const truncated = /(\.{2,}|…)\s*$/.test(String(raw || ""));
  const qPlates = plates.flatMap(plateDigits);
  const maxCount = Math.max(1, ...[...history.values()].map((h) => h.count));
  const out: ShopCandidate[] = [];
  if (remembered && !history.has(remembered)) {
    history.set(remembered, { name: remembered, count: 0, plates: new Set<string>(), creditDays: [], lastPrice: new Map() });
  }
  for (const h of history.values()) {
    if (isOwnShop(h.name)) continue;
    const n = normShop(h.name);
    let score = q ? dice(q, n) : 0;
    if (q && n.startsWith(q)) score = Math.max(score, truncated ? 0.92 : 0.85);
    else if (q && n.includes(q) && q.length >= 3) score = Math.max(score, 0.75);
    else if (q && q.length >= 2 && h.name.split(/\s+/).some((w) => normShop(w).startsWith(q))) score = Math.max(score, 0.7);
    else if (q && q.startsWith(n) && n.length >= 3) score = Math.max(score, 0.8);
    if (qPlates.some((p) => h.plates.has(p))) score = Math.min(1, score + (q ? 0.25 : 0.65));
    if (remembered && h.name === remembered) score = Math.max(score, 0.98);
    score += 0.03 * (h.count / maxCount); // ร้านที่ซื้อบ่อย ได้เปรียบนิดหน่อยเวลาคะแนนสูสี
    if (score > 0.25) out.push({ name: h.name, score: Math.min(1, Math.round(score * 100) / 100) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

// ---------------------------------------------------------------------
//  ตารางร่างบิล
// ---------------------------------------------------------------------
async function insertDraft(row: Omit<Draft, "id">): Promise<Draft> {
  const { data, error } = await admin.from(DRAFT_TABLE).insert(row).select().single();
  if (error) throw new Error(`บันทึกร่างไม่สำเร็จ (สร้างตาราง ${DRAFT_TABLE} หรือยัง?): ${error.message}`);
  return data as Draft;
}

async function getDraft(id: string): Promise<Draft | null> {
  const { data, error } = await admin.from(DRAFT_TABLE).select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`อ่านร่างไม่สำเร็จ: ${error.message}`);
  return data as Draft | null;
}

async function updateDraft(id: string, patch: Partial<Draft>): Promise<Draft> {
  const { data, error } = await admin.from(DRAFT_TABLE)
    .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select().single();
  if (error) throw new Error(`แก้ร่างไม่สำเร็จ: ${error.message}`);
  return data as Draft;
}

// ร่างล่าสุดของคนนี้ที่กำลังรอให้พิมพ์อะไรบางอย่าง
async function waitingDraft(lineId: string, chatId: string): Promise<Draft | null> {
  const since = new Date(Date.now() - 2 * 86400000).toISOString();
  const { data, error } = await admin.from(DRAFT_TABLE).select("*")
    .eq("line_id", lineId).eq("chat_id", chatId).in("step", ["await_brand", "await_qty", "await_kind", "await_price", "await_shop", "await_due", "await_plate", "await_items"]).gte("created_at", since)
    .order("updated_at", { ascending: false }).limit(5);
  if (error) return null;
  // ข้ามตัวรอจดของคำสั่ง "ai จดให้หน่อย"
  return ((data ?? []).find((d: any) => d.source_text !== "__NOTE__") as Draft) ?? null;
}

// ---------------------------------------------------------------------
//  แปลงผลจาก AI -> ร่างบิล
// ---------------------------------------------------------------------
function cleanDate(s: unknown): string | null {
  const m = String(s ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  let y = Number(m[1]);
  if (y > 2400) y -= 543; // เผื่อ AI ส่ง พ.ศ. มา
  return `${y}-${m[2]}-${m[3]}`;
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------
//  ตัวย่อยี่ห้อ: ถ้าไม่รู้จัก ให้ถามคน แล้วจำไว้ (ตาราง line_brand_aliases)
// ---------------------------------------------------------------------
const normAlias = (s: string) => String(s || "").trim().toLowerCase().replace(/[\s.]/g, "");

async function loadAliases(): Promise<Map<string, string>> {
  const { data, error } = await admin.from(ALIAS_TABLE).select("alias, brand");
  if (error) { console.warn(`อ่านตาราง ${ALIAS_TABLE} ไม่สำเร็จ:`, error.message); return new Map(); }
  return new Map((data ?? []).map((r: any) => [normAlias(r.alias), String(r.brand)]));
}

async function saveAlias(alias: string, brand: string, by: string | null) {
  const { error } = await admin.from(ALIAS_TABLE).upsert({ alias: normAlias(alias), brand, created_by: by });
  if (error) console.warn(`บันทึกตัวย่อไม่สำเร็จ:`, error.message);
}

// คืนค่า: ยี่ห้อที่แปลแล้ว + ตัวย่อที่ยังไม่รู้จัก
function resolveBrand(raw: string, supplier: string | null, aliases: Map<string, string>): { brand: string; unknown: string | null } {
  const code = String(raw || "").trim();
  if (!code) return { brand: supplier ?? "", unknown: null };
  // ชื่อเล่นที่ตรงเป๊ะ เช่น "เรือใบไวกิ้ง" -> "เรือใบ" (ให้ราคาล่าสุดใช้ร่วมกัน)
  const exactKw = brandFromKeyword(code);
  if (exactKw?.exact) return { brand: exactKw.brand, unknown: null };
  const known = [...KNOWN_BRANDS, ...new Set(aliases.values())];
  // เขียนชื่อยี่ห้อหลักอยู่แล้ว เช่น "หัววัว oxcis"
  if (known.some((b) => b && code.includes(b))) return { brand: code, unknown: null };
  const prefix = BRAND_PREFIXES.find(([pre]) => normAlias(code).startsWith(pre));
  if (prefix) return { brand: `${prefix[1]} ${code}`, unknown: null };
  const kw = brandFromKeyword(code);
  if (kw) return { brand: kw.exact ? kw.brand : `${kw.brand} ${code}`, unknown: null };
  const mapped = aliases.get(normAlias(code));
  if (mapped !== undefined) {
    if (!mapped || normAlias(mapped) === normAlias(code)) return { brand: code, unknown: null }; // เคยตอบว่า "ใช้ตามที่เขียน"
    return { brand: `${mapped} ${code}`, unknown: null };
  }
  // การ์ด/บิลที่บอกบริษัทชัดเจน เช่น การ์ดเจียไต๋ "RUS", "Blue" -> "เจียไต๋ RUS"
  if (supplier) return { brand: `${supplier} ${code}`, unknown: null };
  return { brand: code, unknown: code };
}

function refreshLastPrices(items: DraftItem[], h: ShopHistory | undefined): DraftItem[] {
  return items.map((it) => {
    const last = h?.lastPrice.get(priceKey(it.formula, it.brand));
    return { ...it, last_price: last?.price ?? it.last_price ?? null };
  });
}

function firstUnknown(items: DraftItem[], supplier: string | null, aliases: Map<string, string>): string | null {
  for (const it of items) {
    const r = resolveBrand(it.brand, supplier, aliases);
    if (r.unknown) return r.unknown;
  }
  return null;
}

async function buildDrafts(orders: ExtractedOrder[], lineId: string, senderName: string, chatId: string, imageHash: string | null = null, sourceText: string | null = null): Promise<Draft[]> {
  const history = await loadShopHistory();
  const aliases = await loadAliases();
  const today = todayInBangkok();
  const drafts: Draft[] = [];
  for (const o of orders.slice(0, MAX_ORDERS_PER_IMAGE)) {
    let lastBrand = "";
    const items = (o.items ?? [])
      .map((it) => {
        // บรรทัดที่ไม่ได้เขียนยี่ห้อ ใช้ยี่ห้อเดียวกับบรรทัดก่อนหน้า
        const b = String(it.brand ?? "").trim();
        if (b) lastBrand = b;
        return { ...it, brand: b || lastBrand };
      })
      .map((it) => {
        let qty = Number(String(it.qty_tons ?? "0").replace(/,/g, "")) || 0;
        let price: number | null = Number(String(it.price ?? "").replace(/,/g, "")) || null;
        // กันเลขเพี้ยน: จำนวนตันเกิน MAX_TONS = น่าจะเป็นราคา ไม่ใช่ตัน
        if (qty > MAX_TONS) {
          if (!price && qty >= MIN_PRICE && qty <= MAX_PRICE) price = qty;
          console.warn(`[QTY] จำนวน ${qty} ตัน ผิดปกติ (เกิน ${MAX_TONS}) ไม่ใช้ บอทจะถามจำนวนใหม่`);
          qty = 0;
        }
        if (price !== null && (price < MIN_PRICE || price > MAX_PRICE)) price = null;
        return {
          formula: normFormulaSep(String(it.formula ?? "").replace(/^RB\s*/i, "").trim()).replace(/\s/g, ""),
          brand: String(it.brand ?? "").trim(),
          qty,
          ...(price ? { price } : {}),
        };
      })
      .filter((it) => it.formula || it.qty);
    if (!items.length) continue;

    let plates = (o.plates ?? []).map((p) => String(p).trim()).filter(Boolean);
    // AI หาทะเบียนไม่เจอ -> ลองหาเองจากข้อความ (เช่น "ทะเบียนรถ 9กฒ 1177")
    if (!plates.length && orders.length === 1) {
      plates = heuristicParse(sourceText ?? lastDocText)[0]?.plates ?? plateDigits(normThaiNumbers(sourceText ?? lastDocText));
    }
    const rawShop = o.customer_shop ? cleanShopName(String(o.customer_shop).trim()) : null;
    // มีแค่คำว่า "ร้าน" / ชื่อว่างหลังตัดคำทั่วไป / ชื่อร้านเรา = สินค้าเข้าร้านเรา
    const stock = Boolean(o.is_own_shop) || !rawShop || !normShop(rawShop) || isOwnShop(rawShop);
    const candidates = stock ? [] : matchShops(rawShop, plates, history);
    const chosen = pickShop(candidates);
    const shopName = stock ? null : chosen?.name ?? null;
    const h = shopName ? history.get(shopName) : undefined;
    const credit = typicalCredit(h);
    // วันที่บิล: คำบอกเวลาในข้อความ (เมื่อวาน/เสาร์ที่แล้ว) > วันที่ในเอกสาร > วันที่ส่งข้อความ
    const ref = msgRefDate || today;
    const aiDate = cleanDate(o.bill_date);
    const billDate = relativeDate(sourceText ?? lastDocText, ref) ??
      (aiDate && aiDate <= addDaysIso(ref, 1) && aiDate >= addDaysIso(ref, -120) ? aiDate : null) ?? ref;

    const supplierRaw = o.supplier ? String(o.supplier).trim() : null;
    const supplier = supplierRaw ? (brandFromKeyword(supplierRaw)?.exact ? brandFromKeyword(supplierRaw)!.brand : supplierRaw) : null;
    let pending: string | null = null;
    const draftItems: DraftItem[] = refreshLastPrices(items.map((it) => {
      const r = resolveBrand(it.brand, supplier, aliases);
      if (r.unknown && !pending) pending = r.unknown;
      return { ...it, brand: r.brand, price: null, last_price: null };
    }), h);

    const orderNo = o.order_no ? String(o.order_no).replace(/^#/, "").trim() : null;
    const dupNote = await findDuplicate(orderNo, supplier, plates.join(", "), draftItems);

    drafts.push(await insertDraft({
      line_id: lineId,
      chat_id: chatId,
      sender_name: senderName,
      supplier,
      order_no: orderNo,
      kind: stock ? "stock" : "customer",
      shop_raw: rawShop,
      shop_name: shopName,
      shop_score: chosen?.score ?? null,
      shop_candidates: candidates,
      plate: plates.join(", ") || null,
      bill_date: billDate,
      // วันครบกำหนด: ถามคนลงทุกครั้ง (ไม่เดาเอง)
      due_date: null,
      credit_days: null,
      items: draftItems,
      pending_brand: pending,
      kind_unsure: Boolean(o.owner_unsure),
      image_hash: imageHash,
      dup_note: dupNote,
      dup_ok: false,
      confirmed_by: null,
      confirmed_at: null,
      source_text: sourceText,
      step: "review",
      saved_order_id: null,
    }));
  }
  return drafts;
}

// ---------------------------------------------------------------------
//  การ์ดร่างบิล
// ---------------------------------------------------------------------
const BROWN = "#4A2E1F";
const pb = (data: Record<string, string>) => new URLSearchParams(data).toString();

function draftTotal(d: Draft): number {
  return d.items.reduce((s, it) => s + it.qty * (it.price ?? 0), 0);
}

// พร้อมให้ "ยืนยัน ส่งให้ตรวจ" (ตรวจ 2 ชั้น): ไม่ต้องมีราคา เพราะคนตรวจใส่ราคาเองได้
function readyToConfirm(d: Draft): boolean {
  if (!TWO_STEP) return draftReady(d);
  return draftReady({ ...d, items: d.items.map((it) => ({ ...it, price: it.price || 1 })) });
}

// ราคา: ไม่มีค่า (null) = ยังไม่ได้ถาม · 0 = กด "ข้าม" ไว้ (ไปใส่ในเว็บทีหลัง)
const missingPrice = (d: Draft) => d.kind === "customer" && d.items.some((it) => it.price == null);
const skippedPrice = (d: Draft) => d.kind === "customer" && d.items.some((it) => it.price === 0);
const SKIP_PRICE_RE = /^\s*(ข้าม|ข้ามราคา|ยังไม่รู้(ราคา)?|ไม่รู้ราคา|ไม่ใส่ราคา|ใส่ทีหลัง|skip)\s*$/i;

function draftReady(d: Draft): boolean {
  if (d.dup_note && !d.dup_ok) return false;
  if (d.pending_brand || d.kind_unsure) return false;
  if (d.items.some((it) => !it.formula || !(it.qty > 0))) return false;
  if (d.kind === "stock") return d.items.every((it) => it.qty > 0);
  return !!d.shop_name && !!d.due_date && !!d.plate && d.items.every((it) => it.qty > 0 && it.price != null && it.price >= 0);
}

function smallText(text: string, color = COLOR.muted, extra: Record<string, unknown> = {}) {
  return { type: "text", text: text || "-", size: "xs", color, wrap: true, ...extra };
}

function draftBubble(d: Draft) {
  const isStock = d.kind === "stock";
  const title = isStock ? "📦 สินค้าเข้าร้านเรา" : "📋 ร่างบิล";
  const sub = ([d.supplier, d.order_no ? `#${d.order_no}` : null].filter(Boolean).join(" ") || "ไม่ระบุเลขคำสั่งซื้อ")
    + (d.sender_name ? ` · ส่งโดย ${d.sender_name}` : "");

  const body: unknown[] = [];
  if (!isStock) {
    if (d.shop_name) {
      body.push(infoRow("ร้าน", d.shop_name, { bold: true }));
      if (d.shop_raw && normShop(d.shop_raw) !== normShop(d.shop_name)) {
        const memo = shopAliases.get(normShop(d.shop_raw)) === d.shop_name ? " · 🧠 จำไว้แล้ว" : "";
        body.push(smallText(`ในเอกสารอ่านได้ "${d.shop_raw}"${d.shop_score ? ` · ตรง ${Math.round(d.shop_score * 100)}%` : ""}${memo}`, COLOR.muted, { align: "end" }));
      }
    } else {
      body.push(infoRow("ร้าน", "⚠️ ยังไม่ได้เลือกร้าน", { color: COLOR.red, bold: true }));
      if (d.shop_raw) body.push(smallText(`ในเอกสารอ่านได้ "${d.shop_raw}"`, COLOR.muted, { align: "end" }));
    }
  }
  body.push(infoRow("ทะเบียน", d.plate || "⚠️ ไม่พบ", d.plate ? {} : { color: COLOR.red }));
  body.push(infoRow("วันที่บิล", d.bill_date ? thaiDate(d.bill_date) : "-"));
  if (!isStock) {
    body.push(infoRow("ครบกำหนด", d.due_date ? `${thaiDate(d.due_date)}${d.credit_days != null ? ` (เครดิต ${d.credit_days} วัน)` : ""}` : "-"));
  }
  body.push({ type: "separator", margin: "md" });

  d.items.forEach((it, i) => {
    const name = `${i + 1}) ${it.formula}${it.brand ? ` ${it.brand}` : ""}`;
    let line: string;
    if (isStock) line = `${tonsText(it.qty)} ตัน`;
    else if (it.price) line = `${tonsText(it.qty)} ตัน × ${baht(it.price).replace(".00", "")} = ${baht(it.qty * it.price)}`;
    else if (it.price === 0) line = `${tonsText(it.qty)} ตัน × ⏳ ยังไม่ใส่ราคา (ใส่ในเว็บทีหลังได้)`;
    else line = `${tonsText(it.qty)} ตัน × ⚠️ รอใส่ราคา${it.last_price ? ` (ล่าสุด ${baht(it.last_price).replace(".00", "")})` : ""}`;
    body.push({
      type: "box", layout: "vertical", margin: "sm", contents: [
        { type: "text", text: name, size: "sm", weight: "bold", color: COLOR.ink, wrap: true },
        smallText(line, it.qty > 0 ? COLOR.ink : COLOR.red),
      ],
    });
  });

  if (!isStock) {
    const total = draftTotal(d);
    body.push({ type: "separator", margin: "md" });
    body.push(infoRow("ยอดรวม", d.items.every((it) => it.price) ? `${baht(total)} บาท` : "⏳ รอใส่ราคา",
      d.items.every((it) => it.price) ? { bold: true, size: "md" } : { bold: true, size: "md", color: "#E8590C" }));
  } else {
    body.push(smallText(`รวม ${tonsText(d.items.reduce((s, it) => s + it.qty, 0))} ตัน · ไม่เข้าระบบเก็บเงิน`, COLOR.muted, { margin: "md" }));
  }

  const btn = (label: string, data: Record<string, string>, style: "primary" | "secondary" | "link" = "secondary", color?: string) => ({
    type: "button", style, height: "sm", ...(color ? { color } : {}),
    action: { type: "postback", label, data: pb({ d: d.id, ...data }), displayText: label },
  });

  if (d.confirmed_by && TWO_STEP) {
    body.push(smallText(
      d.step === "saved" ? `✅ ยืนยันโดย ${d.confirmed_by} · ตรวจแล้ว เข้าระบบเรียบร้อย` : `📨 ยืนยันโดย ${d.confirmed_by} · รอ ${CHECKER_LABEL} ตรวจแล้วกดเข้าระบบ${d.confirmed_at ? ` · ค้าง ${waitText(d.confirmed_at)}` : ""}`,
      d.step === "saved" ? CARD_GREEN : COLOR.orange, { margin: "md", weight: "bold" }));
  }
  if (d.dup_note && !d.dup_ok) {
    body.push(smallText(`⚠️ อาจซ้ำ: ${d.dup_note}`, COLOR.red, { margin: "md", weight: "bold" }));
  }
  if (d.pending_brand) {
    body.push(smallText(`❓ ไม่รู้จักตัวย่อ "${d.pending_brand}" กรุณาตอบว่าคืออะไร`, COLOR.red, { margin: "md", weight: "bold" }));
  }
  if (d.kind_unsure) {
    body.push(smallText("❓ ไม่แน่ใจว่าเป็นของร้านเรา หรือร้านลูกค้า", COLOR.red, { margin: "md", weight: "bold" }));
  }
  if (d.items.some((it) => !it.formula || !(it.qty > 0))) {
    body.push(smallText("❓ อ่านสูตร/จำนวนตันบางรายการไม่ออก", COLOR.red, { margin: "md", weight: "bold" }));
  }

  const footer: unknown[] = [];
  if (d.step === "saved") {
    // 🟢 ตรวจแล้ว: ไม่มีปุ่มแก้ไขแล้ว เหลือแค่ดูต้นฉบับ
    if (d.image_hash || d.source_text) footer.push(btn(d.image_hash ? "🖼 ดูรูปต้นฉบับ" : "📝 ดูข้อความต้นฉบับ", { a: "src" }, "link"));
    return cardShell(d, title, sub, body, footer);
  }
  if (d.dup_note && !d.dup_ok) footer.push(btn("⚠️ ซ้ำ? ตรวจ", { a: "dupq" }, "primary", COLOR.red));
  if (d.pending_brand) footer.push(btn(`❓ ${d.pending_brand} คืออะไร`.slice(0, 20), { a: "brandq" }, "primary", COLOR.orange));
  if (d.kind_unsure) footer.push(btn("❓ ร้านเรา/ร้านลูกค้า", { a: "kindq" }, "primary", COLOR.orange));
  if (d.items.some((it) => !it.formula || !(it.qty > 0))) footer.push(btn("🔢 ใส่จำนวนตัน", { a: "qtyq" }, "primary", COLOR.orange));
  if (isStock) {
    if (!draftReady(d)) { /* ยังมีคำถามค้าง ซ่อนปุ่มบันทึก */ }
    else if (TWO_STEP && !d.confirmed_by) footer.push(btn("✅ ยืนยัน ส่งให้ตรวจ", { a: "confirm" }, "primary", BROWN));
    else footer.push(btn(TWO_STEP ? "✅ ตรวจผ่าน เข้าสต็อก" : "✅ บันทึกเข้าสต็อก", { a: "save" }, "primary", BROWN));
    footer.push(btn("🏪 เป็นของร้านลูกค้า", { a: "tocustomer" }));
  } else {
    if (TWO_STEP && !d.confirmed_by) {
      if (readyToConfirm(d)) footer.push(btn("✅ ยืนยัน ส่งให้ตรวจ", { a: "confirm" }, "primary", BROWN));
    } else if (draftReady(d)) {
      footer.push(btn(TWO_STEP ? "✅ ตรวจผ่าน เข้าระบบ" : "✅ บันทึก", { a: "save" }, "primary", BROWN));
    }
    footer.push(btn(d.items.every((it) => it.price) ? "💰 แก้ราคา" : "💰 ใส่ราคา", { a: "price" }, d.items.every((it) => it.price) ? "secondary" : "primary", d.items.every((it) => it.price) ? undefined : COLOR.orange));
    footer.push(btn(d.shop_name ? "🔄 เปลี่ยนร้าน" : "🏪 เลือกร้าน", { a: "shop" }, d.shop_name ? "secondary" : "primary", d.shop_name ? undefined : COLOR.orange));
    footer.push({
      type: "button", style: "secondary", height: "sm",
      action: { type: "datetimepicker", label: "📅 วันครบกำหนด", data: pb({ d: d.id, a: "due" }), mode: "date", ...(d.due_date ? { initial: d.due_date } : {}) },
    });
    footer.push(btn("📦 สินค้าเข้าร้านเรา", { a: "tostock" }, "link"));
  }
  footer.push(btn("✏️ แก้ข้อมูล", { a: "edit" }, "secondary"));
  if (d.image_hash || d.source_text) footer.push(btn(d.image_hash ? "🖼 ดูรูปต้นฉบับ" : "📝 ดูข้อความต้นฉบับ", { a: "src" }, "link"));
  footer.push(btn("❌ ยกเลิก", { a: "cancel" }, "link"));

  return cardShell(d, title, sub, body, footer);
}

// สีการ์ดตามสถานะ
//   ⚪ ขาว = กำลังลงบิลใหม่   🟠 ส้ม = รอตรวจ   🟢 เขียว = ตรวจแล้ว เข้าระบบแล้ว
const CARD_GREEN = "#2E8B57";
function cardState(d: Draft): "new" | "check" | "saved" {
  if (d.step === "saved") return "saved";
  if (d.step === "await_check" || (d.confirmed_by && TWO_STEP)) return "check";
  return "new";
}
function waitText(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (min < 60) return `${min} นาที`;
  const h = Math.floor(min / 60), m = min % 60;
  return h >= 24 ? `${Math.floor(h / 24)} วัน ${h % 24} ชม.` : `${h} ชม.${m ? ` ${m} นาที` : ""}`;
}
function cardShell(d: Draft, title: string, sub: string, body: unknown[], footer: unknown[]) {
  const state = cardState(d);
  const name = title.replace(/^\S+\s/, "");
  const head = {
    new: { bg: "#FFFFFF", fg: COLOR.ink, sub: COLOR.muted, text: `⚪ กำลังลงบิลใหม่ · ${name}` },
    check: { bg: COLOR.orange, fg: "#FFFFFF", sub: "#FFFFFF", text: `🟠 รอตรวจ · ${name}` },
    saved: { bg: CARD_GREEN, fg: "#FFFFFF", sub: "#FFFFFF", text: `🟢 ตรวจแล้ว · ${name}` },
  }[state];
  return {
    type: "bubble",
    header: {
      type: "box", layout: "vertical", backgroundColor: head.bg, paddingAll: "14px",
      ...(state === "new" ? { borderWidth: "1px", borderColor: "#E5DED6" } : {}),
      contents: [
        { type: "text", text: head.text, weight: "bold", size: "md", color: head.fg, wrap: true },
        { type: "text", text: sub, size: "xs", color: head.sub, wrap: true },
      ],
    },
    body: { type: "box", layout: "vertical", spacing: "sm", paddingAll: "14px", contents: body },
    ...(footer.length ? { footer: { type: "box", layout: "vertical", spacing: "sm", paddingAll: "10px", contents: footer } } : {}),
    styles: { header: { separator: state === "new" } },
  };
}

function draftMessage(d: Draft) {
  const label = d.kind === "stock" ? "📦 สินค้าเข้าร้าน" : `📋 ร่างบิล ${d.shop_name ?? d.shop_raw ?? ""}`;
  return { type: "flex", altText: label.slice(0, 390), contents: draftBubble(d) };
}

function priceQuestion(d: Draft) {
  const lines = d.items.map((it, i) =>
    `${i + 1}) ${it.formula}${it.brand ? ` ${it.brand}` : ""} ${tonsText(it.qty)} ตัน${it.last_price ? ` (ล่าสุด ${baht(it.last_price).replace(".00", "")})` : ""}`);
  const example = d.items.map((it) => String(it.last_price ?? 18600)).join(" ");
  const allLast = d.items.every((it) => it.last_price);
  const qr: unknown[] = [];
  if (allLast) qr.push({ type: "action", action: { type: "message", label: "ใช้ราคาล่าสุด", text: "ใช้ราคาล่าสุด" } });
  qr.push({ type: "action", action: { type: "message", label: "⏭ ข้าม ยังไม่รู้ราคา", text: "ข้าม" } });
  return textMsg(
    `💰 พิมพ์ราคาต่อตัน เรียงตามรายการ เว้นวรรคระหว่างราคา\n\n${lines.join("\n")}\n\nตัวอย่าง: ${example}\n\nยังไม่รู้ราคา กด "⏭ ข้าม" (ไม่บังคับ ไปใส่ในเว็บทีหลังได้)`,
    { items: qr },
  );
}

// ถามวันครบกำหนด: ปุ่มลัดจำนวนวันเครดิต + ปุ่มเลือกวันจากปฏิทิน
async function dueQuestion(d: Draft) {
  const bill = d.bill_date ?? todayInBangkok();
  const h = d.shop_name ? (await loadShopHistory()).get(d.shop_name) : undefined;
  const usual = h?.creditDays.length ? typicalCredit(h) : null;
  const days = [7, 15, 30, 45, 60].filter((n) => n !== usual);
  const items: unknown[] = [];
  if (usual != null) {
    items.push({ type: "action", action: { type: "postback", label: `เหมือนเดิม ${usual} วัน`, data: pb({ d: d.id, a: "credit", v: String(usual) }), displayText: `เครดิต ${usual} วัน` } });
  }
  items.push({ type: "action", action: { type: "message", label: "ครบวันนี้", text: "วันนี้" } });
  for (const n of days) {
    items.push({ type: "action", action: { type: "postback", label: `${n} วัน`, data: pb({ d: d.id, a: "credit", v: String(n) }), displayText: `เครดิต ${n} วัน` } });
  }
  items.push({ type: "action", action: { type: "datetimepicker", label: "📅 เลือกวันครบกำหนด", data: pb({ d: d.id, a: "due" }), mode: "date", initial: addDaysIso(bill, usual ?? 30) } });
  items.push({ type: "action", action: { type: "datetimepicker", label: "🗓 แก้วันที่บิล", data: pb({ d: d.id, a: "billdate" }), mode: "date", initial: bill } });
  return textMsg(
    `📅 ครบกำหนดชำระเมื่อไหร่?
🏪 ${d.shop_name ?? "-"}
🧾 วันที่บิล ${thaiDate(bill)}
` +
    `${usual != null ? `ปกติร้านนี้เครดิต ${usual} วัน\n` : ""}\n` +
    `กดปุ่มด้านล่าง หรือพิมพ์\n• จำนวนวัน เช่น 45\n• วันที่ เช่น 15/12/69\n• หรือ วันนี้ / พรุ่งนี้ / ศุกร์หน้า`,
    { items: items.slice(0, 13) },
  );
}

// อ่านคำตอบวันครบกำหนด: "45" / "เครดิต 45 วัน" / "15/12" / "15/12/69" / "15-12-2569"
function parseDueAnswer(text: string, billDate: string): { due: string; credit: number } | null {
  const t = text.trim().replace(/^ครบ(กำหนด)?\s*/, "").replace(/^(ภายใน|วัน)\s*(?=นี้|พรุ่ง|มะรืน)/, "วัน");
  const relDue = relativeDate(t, todayInBangkok(), true); // วันนี้ = วันที่ปัจจุบันตามเวลาไทย
  if (relDue) {
    const due = relDue;
    const credit = diffDays(billDate, due);
    return credit >= 0 && credit <= 365 ? { due, credit } : null;
  }
  const n = t.match(/^(?:เครดิต|cr)?\s*(\d{1,3})\s*(?:วัน)?$/i);
  if (n) {
    const c = Number(n[1]);
    return c <= 365 ? { due: addDaysIso(billDate, c), credit: c } : null;
  }
  const m = t.match(/^(?:วันที่\s*)?(\d{1,2})\s*[\/.\-]\s*(\d{1,2})(?:\s*[\/.\-]\s*(\d{2,4}))?$/);
  if (!m) return null;
  const day = Number(m[1]), mon = Number(m[2]);
  if (day < 1 || day > 31 || mon < 1 || mon > 12) return null;
  let y: number;
  if (!m[3]) y = Number(billDate.slice(0, 4));
  else {
    y = Number(m[3]);
    if (y < 100) y = y >= 40 ? 2500 + y - 543 : 2000 + y; // 69 = พ.ศ.2569
    else if (y > 2400) y -= 543;
  }
  let due = `${y}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (!m[3] && due < billDate) due = `${y + 1}${due.slice(4)}`;
  if (!Number.isFinite(Date.parse(due))) return null;
  const credit = diffDays(billDate, due);
  return credit >= 0 && credit <= 365 ? { due, credit } : null;
}

function shopQuestion(d: Draft) {
  const items: unknown[] = d.shop_candidates.slice(0, 5).map((c, i) => ({
    type: "action",
    action: { type: "postback", label: c.name.slice(0, 20), data: pb({ d: d.id, a: "pick", i: String(i) }), displayText: c.name },
  }));
  if (d.shop_raw) {
    items.push({ type: "action", action: { type: "postback", label: "ใช้ชื่อตามเอกสาร", data: pb({ d: d.id, a: "rawshop" }), displayText: `ใช้ชื่อ "${d.shop_raw}"` } });
  }
  const list = d.shop_candidates.length
    ? d.shop_candidates.slice(0, 5).map((c, i) => `${i + 1}) ${c.name} · ตรง ${Math.round(c.score * 100)}%`).join("\n")
    : "ไม่พบร้านที่ชื่อใกล้เคียงในระบบ";
  return textMsg(
    `🏪 เลือกร้าน${d.shop_raw ? ` (ในเอกสารอ่านได้ "${d.shop_raw}")` : ""}\n\n${list}\n\nกดเลือกด้านล่าง หรือพิมพ์ชื่อร้านเอง`,
    items.length ? { items: items.slice(0, 13) } : undefined,
  );
}

// แยกราคาที่พิมพ์มา: "18600 15200" / "18,600 15,200" / "18600,15200" / ขึ้นบรรทัดใหม่
function parsePrices(text: string): number[] {
  const tokens = text.trim().split(/[\s\n]+/).flatMap((t) =>
    /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? [t.replace(/,/g, "")] : t.split(","));
  return tokens.map((t) => Number(t.replace(/[^\d.]/g, ""))).filter((n) => Number.isFinite(n) && n > 0);
}

// ---------------------------------------------------------------------
//  บันทึกจริง
// ---------------------------------------------------------------------
async function saveDraft(d: Draft, checkerName: string | null = null): Promise<string> {
  const ref = [d.supplier, d.order_no ? `#${d.order_no}` : null].filter(Boolean).join(" ");
  if (d.kind === "stock") {
    const { error } = await admin.from(STOCK_TABLE).insert({
      supplier: d.supplier, order_no: d.order_no, plate: d.plate, bill_date: d.bill_date,
      items: d.items.map((it) => ({ formula: it.formula, brand: it.brand, qty: it.qty })),
      sender_name: d.sender_name, draft_id: d.id,
    });
    if (error) throw new Error(`บันทึกสต็อกไม่สำเร็จ (สร้างตาราง ${STOCK_TABLE} หรือยัง?): ${error.message}`);
    await updateDraft(d.id, { step: "saved" });
    return `✅ บันทึกสินค้าเข้าร้านเราแล้ว\n${d.items.map((it) => `• ${it.formula}${it.brand ? ` ${it.brand}` : ""} ${tonsText(it.qty)} ตัน`).join("\n")}`;
  }

  await rememberShopAlias(d.shop_raw, d.shop_name, checkerName ?? d.confirmed_by ?? d.sender_name);
  const products = d.items.map((it) => ({ formula: it.formula, qty: it.qty, price: it.price ?? 0, note: it.brand || "" }));
  const total = products.reduce((s, p) => s + p.qty * p.price, 0);
  const { data, error } = await admin.from(TABLE_NAME).insert({
    bill_date: d.bill_date,
    due_date: d.due_date,
    shop_name: d.shop_name,
    plate: d.plate,
    note: `ลงทะเบียนผ่าน LINE โดย ${d.sender_name ?? "-"}` +
      `${d.confirmed_by ? ` · ยืนยันโดย ${d.confirmed_by}` : ""}${checkerName ? ` · ตรวจโดย ${checkerName}` : ""}${ref ? ` · ${ref}` : ""}`,
    products,
    total,
    status: "pending",
  }).select("id").single();
  if (error) throw new Error(`บันทึกบิลไม่สำเร็จ: ${error.message}`);
  await updateDraft(d.id, { step: "saved", saved_order_id: String(data?.id ?? "") });
  const noPrice = products.some((p) => !(p.price > 0));
  return `✅ บันทึกบิลแล้ว\n🏪 ${d.shop_name}\n💰 ${noPrice ? `⏳ รอใส่ราคา${total > 0 ? ` (มีราคาแล้ว ${baht(total)} บาท)` : ""} · ไปใส่ราคาในเว็บ` : `${baht(total)} บาท`}\n📅 ครบกำหนด ${thaiDate(d.due_date!)}\n\nดู/แก้ไขได้ในเว็บ${APP_URL ? `\n🔗 ${APP_URL}` : ""}`;
}

// ---------------------------------------------------------------------
//  ตัวจัดการเหตุการณ์จาก LINE
// ---------------------------------------------------------------------
const ORDER_TEXT_HINT = /\d{1,2}\s*-\s*\d{1,2}\s*-\s*\d{1,2}/;
const ORDER_WORDS = /ตัน|ton|=|กระสอบ|ลูก/i;
// สูตร แล้วตามด้วยตัวเลขจำนวน เช่น "13-13-21 2" (ไม่มีคำว่าตันก็นับ)
const FORMULA_QTY = /(?<!\d)\d{1,2}\s*-\s*\d{1,2}\s*-\s*\d{1,2}(?!\d)\s*[^\d\n]{0,15}\s*[=:]?\s*\d+(?:\.\d+)?(?![\d.:])/;
const looksLikeOrderText = (t: string) => ORDER_TEXT_HINT.test(t) && (ORDER_WORDS.test(t) || FORMULA_QTY.test(t));

// เมนู "✏️ แก้ข้อมูล"
function editMenu(d: Draft) {
  const qr = (label: string, f: string) => ({ type: "action", action: { type: "postback", label, data: pb({ d: d.id, a: "editf", f }), displayText: label } });
  const items: unknown[] = [qr("🚚 ทะเบียนรถ", "plate"), qr("📦 สูตร/ตัน/ยี่ห้อ", "items")];
  if (d.kind === "customer") items.push(qr("🏪 ร้าน", "shop"), qr("💰 ราคา", "price"));
  items.push({ type: "action", action: { type: "datetimepicker", label: "📅 วันที่บิล", data: pb({ d: d.id, a: "billdate" }), mode: "date", ...(d.bill_date ? { initial: d.bill_date } : {}) } });
  if (d.kind === "customer") {
    items.push({ type: "action", action: { type: "datetimepicker", label: "📆 วันครบกำหนด", data: pb({ d: d.id, a: "due" }), mode: "date", ...(d.due_date ? { initial: d.due_date } : {}) } });
  }
  items.push(qr(d.kind === "stock" ? "🏪 เป็นของลูกค้า" : "📦 เป็นของร้านเรา", d.kind === "stock" ? "tocustomer" : "tostock"));
  return textMsg("✏️ จะแก้อะไร\nกดเลือกด้านล่าง", { items: items.slice(0, 13) });
}

function itemsAsText(d: Draft) {
  return d.items.map((it) => `${it.formula} ${it.brand ? `${it.brand} ` : ""}${tonsText(it.qty)}`).join("\n");
}

// แยกรายการสินค้าที่พิมพ์มา บรรทัดละ 1 รายการ เช่น "15-15-15 หัววัว 10" / "21-7-14เรือใบ=7ตัน"
function parseItemLines(text: string): { formula: string; brand: string; qty: number }[] {
  text = normFormulaSep(normThaiNumbers(text));
  const out: { formula: string; brand: string; qty: number }[] = [];
  let lastBrand = "";
  for (const raw of text.split(/\n|,(?=\s*\d{1,2}\s*-)/)) {
    const line = raw.trim();
    const m = line.match(/(\d{1,2})\s*-\s*(\d{1,2})\s*-\s*(\d{1,2})/);
    if (!m) continue;
    const formula = `${m[1]}-${m[2]}-${m[3]}`;
    const before = line.slice(0, m.index).replace(/^[\d.)\s]+/, "").trim();
    const after = line.slice((m.index ?? 0) + m[0].length);
    const q = after.match(/(\d+(?:\.\d+)?)/);
    const qty = q ? Number(q[1]) : 0;
    const between = (q ? after.slice(0, q.index) : after).replace(/[=:]/g, " ").trim();
    let brand = (between || before).replace(/ตัน|ton/gi, "").trim();
    if (brand) lastBrand = brand; else brand = lastBrand;
    out.push({ formula, brand, qty });
  }
  return out;
}

function brandQuestion(d: Draft) {
  const code = d.pending_brand ?? "";
  const lines = d.items.filter((it) => it.brand === code).map((it) => `• ${it.formula}${code} ${tonsText(it.qty)} ตัน`);
  const items: unknown[] = KNOWN_BRANDS.slice(0, 10).map((b) => ({
    type: "action",
    action: { type: "postback", label: b.slice(0, 20), data: pb({ d: d.id, a: "brand", v: b }), displayText: `${code} = ${b}` },
  }));
  items.push({ type: "action", action: { type: "postback", label: "ใช้ตามที่เขียน", data: pb({ d: d.id, a: "brand", v: "" }), displayText: `ใช้ "${code}" ตามที่เขียน` } });
  return textMsg(
    `❓ "${code}" คืออะไร\n${lines.join("\n")}\n\nกดเลือกยี่ห้อด้านล่าง หรือพิมพ์คำตอบเอง\n(ตอบครั้งเดียว ครั้งหน้าบอทจะจำได้)`,
    { items: items.slice(0, 13) },
  );
}

const badItemIndex = (d: Draft) => d.items.findIndex((it) => !it.formula || !(it.qty > 0));

function qtyQuestion(d: Draft) {
  const i = badItemIndex(d);
  const it = d.items[i];
  if (!it) return textMsg("ข้อมูลสูตร/จำนวนครบแล้ว");
  const name = `${it.formula || "(อ่านสูตรไม่ออก)"}${it.brand ? ` ${it.brand}` : ""}`;
  const need = !it.formula ? "สูตรและจำนวนตัน เช่น 15-15-15 10" : "จำนวนตัน เช่น 10.5";
  return textMsg(`🔢 รายการที่ ${i + 1}: ${name}\nอ่านไม่ออก กรุณาพิมพ์${need}`);
}

function kindQuestion(d: Draft) {
  const qr = (label: string, v: string) => ({ type: "action", action: { type: "postback", label, data: pb({ d: d.id, a: "kind", v }), displayText: label } });
  return textMsg(
    `❓ ออเดอร์นี้เป็นของใคร\nทะเบียน ${d.plate ?? "-"}${d.shop_raw ? `\nในเอกสารเขียนว่า "${d.shop_raw}"` : ""}`,
    { items: [qr("📦 ร้านเรา (สต็อก)", "stock"), qr("🏪 ร้านลูกค้า", "customer")] },
  );
}

// เลือกคำถามถัดไปที่ต้องถาม: ยี่ห้อ -> สูตร/ตัน -> ร้านเรา/ลูกค้า -> ร้าน -> ราคา
async function askNext(d: Draft, who?: string): Promise<{ draft: Draft; question: any | null }> {
  // คนที่กดปุ่มล่าสุดเป็นคนตอบคำถามถัดไป
  if (who && who !== d.line_id) d = await updateDraft(d.id, { line_id: who });
  if (d.dup_note && !d.dup_ok) {
    const next = d.step === "await_dup" ? d : await updateDraft(d.id, { step: "await_dup" });
    return { draft: next, question: dupQuestion(next) };
  }
  if (d.pending_brand) {
    const next = d.step === "await_brand" ? d : await updateDraft(d.id, { step: "await_brand" });
    return { draft: next, question: brandQuestion(next) };
  }
  if (badItemIndex(d) >= 0) {
    const next = d.step === "await_qty" ? d : await updateDraft(d.id, { step: "await_qty" });
    return { draft: next, question: qtyQuestion(next) };
  }
  if (d.kind_unsure) {
    const next = d.step === "await_kind" ? d : await updateDraft(d.id, { step: "await_kind" });
    return { draft: next, question: kindQuestion(next) };
  }
  if (d.kind === "customer" && !d.shop_name) {
    const next = d.step === "await_shop" ? d : await updateDraft(d.id, { step: "await_shop" });
    return { draft: next, question: shopQuestion(next) };
  }
  if (d.kind === "customer" && !d.due_date) {
    const next = d.step === "await_due" ? d : await updateDraft(d.id, { step: "await_due" });
    return { draft: next, question: await dueQuestion(next) };
  }
  // ตรวจ 2 ชั้น: ก่อนยืนยันไม่ต้องถามราคา (คนตรวจจะใส่เอง)  ชั้นเดียว: ถามเลย
  if (missingPrice(d) && (!TWO_STEP || d.confirmed_by)) {
    const next = d.step === "await_price" ? d : await updateDraft(d.id, { step: "await_price" });
    return { draft: next, question: priceQuestion(next) };
  }
  const finalStep = d.confirmed_by && TWO_STEP ? "await_check" : "review";
  const next = d.step === finalStep ? d : await updateDraft(d.id, { step: finalStep });
  return { draft: next, question: null };
}

// ตอบว่าตัวย่อคืออะไร (brand = "" แปลว่าใช้ตามที่เขียน)
async function answerBrand(event: any, d: Draft, brand: string) {
  const code = d.pending_brand;
  if (!code) return;
  await saveAlias(code, brand.trim(), await lineDisplayName(event.source.userId));
  const aliases = await loadAliases();
  aliases.set(normAlias(code), brand.trim());
  let items = d.items.map((it) => it.brand === code ? { ...it, brand: resolveBrand(it.brand, null, aliases).brand } : it);
  if (d.shop_name) items = refreshLastPrices(items, (await loadShopHistory()).get(d.shop_name));
  const pending = firstUnknown(items, null, aliases);
  const updated = await updateDraft(d.id, { items, pending_brand: pending, step: "review" });
  const { draft, question } = await askNext(updated, event.source.userId);
  const msgs: unknown[] = [textMsg(brand.trim() ? `👍 จำไว้แล้ว: "${code}" = ${brand.trim()}` : `👍 จำไว้แล้ว: ใช้ "${code}" ตามที่เขียน`), draftMessage(draft)];
  if (question) msgs.push(question);
  await replyOrPush(event, msgs);
}

// ---------------------------------------------------------------------
//  ตรวจรายการซ้ำ: รูปเดิม / เลขคำสั่งซื้อเดิม / ทะเบียน+สูตร+ตัน เหมือนเดิม
// ---------------------------------------------------------------------
const whenText = (iso: string) =>
  new Date(iso).toLocaleString("th-TH", { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const itemsSig = (items: { formula?: string; qty?: number }[]) =>
  items.map((it) => `${String(it.formula ?? "").replace(/\s/g, "")}|${Number(it.qty ?? 0)}`).sort().join(";");

async function findSeenImage(hash: string): Promise<{ created_at: string; count: number; shops: string[] } | null> {
  const { data } = await admin.from(DRAFT_TABLE).select("created_at, shop_name, kind, step")
    .eq("image_hash", hash).neq("step", "cancelled").order("created_at", { ascending: true }).limit(20);
  if (!data?.length) return null;
  const shops = [...new Set(data.map((r: any) => r.kind === "stock" ? "ร้านเรา" : (r.shop_name || "ยังไม่ระบุร้าน")))];
  return { created_at: data[0].created_at, count: data.length, shops };
}

async function findDuplicate(orderNo: string | null, supplier: string | null, plate: string | null, items: { formula: string; qty: number }[]): Promise<string | null> {
  // 1) เลขคำสั่งซื้อเดิม
  if (orderNo) {
    const { data: ds } = await admin.from(DRAFT_TABLE).select("created_at, shop_name, step")
      .eq("order_no", orderNo).neq("step", "cancelled").order("created_at", { ascending: true }).limit(1);
    if (ds?.length) return `เลขคำสั่งซื้อ #${orderNo} เคยส่งมาแล้วเมื่อ ${whenText(ds[0].created_at)}${ds[0].step === "saved" ? " (บันทึกแล้ว)" : ""}`;
    const { data: bills } = await admin.from(TABLE_NAME).select("shop_name, bill_date").ilike("note", `%#${orderNo}%`).limit(1);
    if (bills?.length) return `เลขคำสั่งซื้อ #${orderNo} มีในเว็บแล้ว (${bills[0].shop_name ?? "-"})`;
  }
  // 2) ทะเบียน + สูตร + ตัน เหมือนกันทุกรายการ
  const plates = plateDigits(plate ?? "");
  if (!plates.length || !items.length) return null;
  const sig = itemsSig(items);
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data: drafts } = await admin.from(DRAFT_TABLE).select("plate, items, shop_name, kind, step, created_at")
    .gte("created_at", since).neq("step", "cancelled").limit(500);
  const hit = (drafts ?? []).find((r: any) =>
    plateDigits(r.plate ?? "").some((p) => plates.includes(p)) && itemsSig(Array.isArray(r.items) ? r.items : []) === sig);
  if (hit) {
    return `ทะเบียน ${plates.join(", ")} สูตรและจำนวนตันเหมือนรายการเมื่อ ${whenText(hit.created_at)}` +
      ` (${hit.kind === "stock" ? "ร้านเรา" : hit.shop_name ?? "ยังไม่ระบุร้าน"}${hit.step === "saved" ? " · บันทึกแล้ว" : ""})`;
  }
  const { data: bills } = await admin.from(TABLE_NAME).select("plate, products, shop_name, bill_date, created_at")
    .gte("created_at", since).limit(500);
  const billHit = (bills ?? []).find((r: any) =>
    plateDigits(r.plate ?? "").some((p) => plates.includes(p)) && itemsSig(Array.isArray(r.products) ? r.products : []) === sig);
  if (billHit) return `ทะเบียน ${plates.join(", ")} สูตรและจำนวนตันเหมือนบิลในเว็บ (${billHit.shop_name ?? "-"} · ${billHit.bill_date ? thaiDate(String(billHit.bill_date).slice(0, 10)) : ""})`;
  return null;
}

function dupQuestion(d: Draft) {
  const qr = (label: string, v: string) => ({ type: "action", action: { type: "postback", label, data: pb({ d: d.id, a: "dup", v }), displayText: label } });
  return textMsg(
    `⚠️ รายการนี้อาจซ้ำ\n${d.dup_note}\n\nจะลงทะเบียนซ้ำอีกครั้งไหม`,
    { items: [qr("✅ ลงซ้ำ (คนละเที่ยว)", "yes"), qr("❌ ไม่ลง ซ้ำแน่นอน", "no")] },
  );
}

async function handleOrderInput(event: any, input: { image?: { base64: string; mime: string; hash?: string }; text?: string }) {
  const userId: string = event.source.userId;
  const chatId = chatIdOf(event.source);
  const inGroup = isGroupChat(event.source);
  if (!inGroup) await showLoading(userId);
  const sender = await displayNameFor(userId, event.source);
  msgRefDate = event?.timestamp
    ? new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Number(event.timestamp)))
    : todayInBangkok();
  let orders: ExtractedOrder[];
  try {
    orders = await extractOrders(input);
  } catch (err) {
    console.error(err);
    await replyOrPush(event, [textMsg(`❌ อ่านข้อมูลไม่สำเร็จ ลองส่งใหม่อีกครั้ง\n(${err instanceof Error ? err.message.slice(0, 150) : String(err)})`)]);
    return;
  }
  if (!orders.length) {
    // ในกลุ่มมีรูปอื่น ๆ เยอะ ถ้าไม่ใช่ออเดอร์ให้เงียบไว้
    if (!inGroup) {
      const seen = lastDocText.trim()
        ? `\n\n🔎 AI อ่านรูปได้ว่า:\n"""\n${lastDocText.trim().slice(0, 600)}\n"""\n(ถ้าตรงนี้ผิด แปลว่ารูปไม่ชัด ถ้าตรงนี้ถูก แคปข้อความนี้ส่งให้ผู้ดูแล)`
        : "";
      await replyOrPush(event, [
        textMsg(`🤔 ไม่พบข้อมูลคำสั่งซื้อปุ๋ยในรูป/ข้อความนี้\nลองแคปให้เห็นทะเบียน สูตร และจำนวนตันชัด ๆ${seen}`),
        textMsg("✍️ หรือพิมพ์ข้อมูลเองได้เลย เช่น\nรถ 70-5623,5624\nไวกิ้ง 21-7-14 5 ตัน\n8-24-24 1 ตัน\nร้าน เกษตรกิจ"),
      ]);
    }
    return;
  }

  const drafts = await buildDrafts(orders, userId, sender, chatId, input.image?.hash ?? null, input.text ?? null);
  const messages: unknown[] = [];
  const dupCount = drafts.filter((d) => d.dup_note).length;
  if (drafts.length > 1 && dupCount) messages.push(textMsg(`⚠️ มี ${dupCount} รายการที่อาจซ้ำของเดิม กดปุ่ม "⚠️ ซ้ำ? ตรวจ" ในการ์ดก่อนบันทึก`));
  if (orders.length > MAX_ORDERS_PER_IMAGE) messages.push(textMsg(`⚠️ อ่านได้เกิน ${MAX_ORDERS_PER_IMAGE} รายการ แสดงแค่ ${MAX_ORDERS_PER_IMAGE} รายการแรก ส่งที่เหลือแยกอีกครั้ง`));
  if (drafts.length === 1) messages.push(draftMessage(drafts[0]));
  else if (drafts.length > 1) {
    messages.push(textMsg(`📋 อ่านได้ ${drafts.length} ออเดอร์ ปัดการ์ดซ้าย-ขวาเพื่อตรวจทีละใบ`));
    messages.push({ type: "flex", altText: `📋 ร่างบิล ${drafts.length} รายการ`, contents: { type: "carousel", contents: drafts.map(draftBubble) } });
  }

  // ร่างเดียว + ยังไม่มีราคา -> ถามราคาต่อเลย
  const who = inGroup ? `👤 ${sender} ` : "";
  const withWho = (m: any) => (who ? { ...m, text: `${who}ตอบได้เลย (หรือคนอื่นกดปุ่มในการ์ดเพื่อตอบแทน)\n\n${m.text}` } : m);
  if (drafts.length === 1) {
    const { question } = await askNext(drafts[0]);
    if (question) messages.push(withWho(question));
  }
  if (!messages.length) messages.push(textMsg("ไม่มีรายการใหม่ให้ลงทะเบียน"));
  await replyOrPush(event, messages);
}

// ข้อความที่พิมพ์ตอบ ระหว่างที่ร่างรอราคา / รอชื่อร้าน
async function handleDraftAnswer(event: any, d: Draft, text: string): Promise<boolean> {
  // ข้อความที่ดูเป็นออเดอร์ใหม่ ไม่ใช่คำตอบ -> ปล่อยไปสร้างร่างใหม่
  const looksLikeNewOrder = ORDER_TEXT_HINT.test(text) && (/ตัน|ton|=|รถ|ร้าน/i.test(text) || text.length > 25);

  if (d.step === "await_due") {
    if (text.trim().length > 30) return false;
    const r = parseDueAnswer(text, d.bill_date ?? todayInBangkok());
    if (!r) {
      if (!/\d/.test(text)) return false; // คุยเรื่องอื่น ไม่ใช่คำตอบ (วันนี้/พรุ่งนี้ อ่านได้ด้านบนแล้ว)
      await replyOrPush(event, [textMsg("อ่านไม่ออก พิมพ์จำนวนวัน เช่น 45 หรือวันที่ เช่น 15/12/69"), await dueQuestion(d)]);
      return true;
    }
    const { draft, question } = await askNext(await updateDraft(d.id, {
      due_date: r.due, credit_days: r.credit, bill_date: d.bill_date ?? todayInBangkok(), step: "review",
    }), event.source.userId);
    const msgs: unknown[] = [textMsg(`✅ ครบกำหนด ${thaiDate(r.due)} (เครดิต ${r.credit} วัน)`), draftMessage(draft)];
    if (question) msgs.push(question);
    await replyOrPush(event, msgs);
    return true;
  }

  if (d.step === "await_price") {
    if (looksLikeNewOrder) return false;
    let prices: number[];
    if (SKIP_PRICE_RE.test(text)) {
      // ข้ามราคา: รายการที่ยังไม่มีราคา = 0 (บันทึกเข้าเว็บได้ ใส่ราคาทีหลัง)
      const items = d.items.map((it) => ({ ...it, price: it.price && it.price > 0 ? it.price : 0 }));
      const { draft, question } = await askNext(await updateDraft(d.id, { items, step: "review" }));
      const msgs: unknown[] = [textMsg("⏭ ข้ามราคาไว้ก่อน บันทึกเข้าเว็บได้เลย ไปใส่ราคาในเว็บทีหลัง"), draftMessage(draft)];
      if (question) msgs.push(question);
      await replyOrPush(event, msgs);
      return true;
    }
    if (text.trim() === "ใช้ราคาล่าสุด") {
      if (!d.items.every((it) => it.last_price)) {
        await replyOrPush(event, [textMsg("บางรายการไม่มีราคาล่าสุด กรุณาพิมพ์ราคาเอง"), priceQuestion(d)]);
        return true;
      }
      prices = d.items.map((it) => it.last_price!);
    } else {
      // รับเฉพาะข้อความที่เป็นตัวเลขล้วน (กันเอาตัวเลขจากข้อความคุยทั่วไปมาเป็นราคา)
      if (!/^[\s\d,.]+(บาท)?$/.test(text.trim())) return false;
      prices = parsePrices(text);
      if (!prices.length) return false;
      if (prices.length === 1 && d.items.length > 1) {
        await replyOrPush(event, [textMsg(`มี ${d.items.length} รายการ กรุณาพิมพ์ราคาให้ครบ ${d.items.length} ราคา เว้นวรรคระหว่างกัน`)]);
        return true;
      }
      if (prices.length !== d.items.length) {
        await replyOrPush(event, [textMsg(`พิมพ์มา ${prices.length} ราคา แต่มี ${d.items.length} รายการ ลองใหม่อีกครั้ง`), priceQuestion(d)]);
        return true;
      }
    }
    // ราคาต่ำกว่า 1,000 (เช่น 1) = ยังไม่รู้ราคา -> นับเป็นข้าม ไม่ให้ยอดเพี้ยน
    const tiny = prices.some((p) => p > 0 && p < MIN_PRICE);
    const items = d.items.map((it, i) => ({ ...it, price: prices[i] >= MIN_PRICE ? prices[i] : 0 }));
    const { draft, question } = await askNext(await updateDraft(d.id, { items, step: "review" }));
    if (tiny) {
      const msgs: unknown[] = [textMsg(`⚠️ ราคาต่ำกว่า 1,000 บาท/ตัน ถือว่ายังไม่รู้ราคา (ตั้งเป็น "รอใส่ราคา")\nรู้ราคาแล้วค่อยกด 💰 ใส่ราคา หรือใส่ในเว็บ`), draftMessage(draft)];
      if (question) msgs.push(question);
      await replyOrPush(event, msgs);
      return true;
    }
    const msgs: unknown[] = [draftMessage(draft)];
    if (question) msgs.push(question);
    await replyOrPush(event, msgs);
    return true;
  }

  if (d.step === "await_shop") {
    const name = text.trim();
    if (!name || name.length > 80 || ORDER_TEXT_HINT.test(name)) return false;
    const history = await loadShopHistory();
    const exact = [...history.keys()].find((n) => normShop(n) === normShop(name));
    const shop = exact ?? name;
    const h = history.get(shop);
    const credit = typicalCredit(h);
    const items = d.items.map((it) => {
      const last = h?.lastPrice.get(priceKey(it.formula, it.brand));
      return { ...it, last_price: last?.price ?? it.last_price };
    });
    const { draft, question } = await askNext(await updateDraft(d.id, {
      shop_name: shop, shop_score: null, items,
      step: "review",
    }));
    const msgs: unknown[] = [];
    if (!exact) msgs.push(textMsg(`🆕 "${shop}" เป็นร้านใหม่ในระบบ`));
    msgs.push(draftMessage(draft));
    if (question) msgs.push(question);
    await replyOrPush(event, msgs);
    return true;
  }

  if (d.step === "await_plate") {
    const plate = text.trim();
    if (!plate || plate.length > 80 || !/\d/.test(plate) || ORDER_TEXT_HINT.test(plate)) return false;
    const plates = plateDigits(plate);
    const value = plates.length ? plate.replace(/\s*\n\s*/g, ", ") : plate;
    const { draft, question } = await askNext(await updateDraft(d.id, { plate: value, step: "review" }));
    const msgs: unknown[] = [textMsg(`✅ แก้ทะเบียนเป็น ${value}`), draftMessage(draft)];
    if (question) msgs.push(question);
    await replyOrPush(event, msgs);
    return true;
  }

  if (d.step === "await_items") {
    const parsed = parseItemLines(text);
    if (!parsed.length) {
      await replyOrPush(event, [textMsg("อ่านรายการไม่ออก พิมพ์บรรทัดละ 1 รายการ เช่น\n15-15-15 หัววัว 10\n46-0-0 เจียไต๋ 5")]);
      return true;
    }
    const aliases = await loadAliases();
    const h = d.shop_name ? (await loadShopHistory()).get(d.shop_name) : undefined;
    const old = new Map(d.items.map((it) => [`${it.formula}|${it.brand}`, it.price]));
    let items: DraftItem[] = parsed.map((it) => {
      const brand = resolveBrand(it.brand, d.supplier, aliases).brand;
      return { formula: it.formula, brand, qty: it.qty, price: old.get(`${it.formula}|${brand}`) ?? null, last_price: null };
    });
    items = refreshLastPrices(items, h);
    const pending = firstUnknown(parsed.map((it) => ({ ...it, price: null, last_price: null })), d.supplier, aliases);
    const { draft, question } = await askNext(await updateDraft(d.id, { items, pending_brand: pending, step: "review" }));
    const msgs: unknown[] = [textMsg(`✅ แก้รายการสินค้าแล้ว (${items.length} รายการ)`), draftMessage(draft)];
    if (question) msgs.push(question);
    await replyOrPush(event, msgs);
    return true;
  }

  if (d.step === "await_qty") {
    const i = badItemIndex(d);
    if (i < 0 || looksLikeNewOrder || text.trim().length > 30 || !/\d/.test(text)) return false;
    const formula = text.match(/\d{1,2}\s*-\s*\d{1,2}\s*-\s*\d{1,2}/)?.[0]?.replace(/\s/g, "");
    const rest = formula ? text.replace(/\d{1,2}\s*-\s*\d{1,2}\s*-\s*\d{1,2}/, " ") : text;
    const qty = Number((rest.replace(/,/g, "").match(/\d+(\.\d+)?/) ?? [""])[0]);
    const it = d.items[i];
    if (qty > MAX_TONS) {
      await replyOrPush(event, [textMsg(`⚠️ ${qty.toLocaleString()} ตัน ดูเยอะผิดปกติ ถ้าเป็นราคา ให้กด "💰 ใส่ราคา" บนการ์ดแทน\nพิมพ์จำนวนตันอีกครั้ง เช่น 10 หรือ 0.5`)]);
      return true;
    }
    if (!it.formula && !formula) { await replyOrPush(event, [qtyQuestion(d)]); return true; }
    if (!(qty > 0)) {
      if (!formula) return false;
    }
    const items = d.items.map((x, j) => j === i ? { ...x, formula: x.formula || formula || "", qty: qty > 0 ? qty : x.qty } : x);
    const { draft, question } = await askNext(await updateDraft(d.id, { items, step: "review" }));
    const msgs: unknown[] = [draftMessage(draft)];
    if (question) msgs.push(question);
    await replyOrPush(event, msgs);
    return true;
  }

  if (d.step === "await_brand") {
    const answer = text.trim();
    if (!answer || answer.length > 40 || ORDER_TEXT_HINT.test(answer)) return false;
    await answerBrand(event, d, answer === "ใช้ตามที่เขียน" ? "" : answer);
    return true;
  }
  return false;
}

// คำสั่ง "รอตรวจ": แสดงร่างที่คนที่ 1 ยืนยันแล้ว รอคนที่ 3 ตรวจ
// หลังบันทึก: ข้อความผล + การ์ดสีเขียว (ถ้าบันทึกสำเร็จ)
async function savedMessages(id: string, msg: string): Promise<unknown[]> {
  const after = await getDraft(id);
  return after?.step === "saved" ? [textMsg(msg), draftMessage(after)] : [textMsg(msg)];
}

async function handlePendingCheck(event: any) {
  const src = event.source ?? {};
  if (!(await isAllowed(src))) return;
  const checker = await isChecker(src.userId, src);
  let q = admin.from(DRAFT_TABLE).select("*").eq("step", "await_check").order("confirmed_at", { ascending: true }).limit(10);
  if (!checker) q = q.eq("chat_id", chatIdOf(src)); // คนทั่วไปเห็นเฉพาะของแชตนี้ คนตรวจเห็นทั้งหมด
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const list = (data ?? []) as Draft[];
  if (!list.length) { await replyOrPush(event, [textMsg("✅ ไม่มีบิลค้างตรวจ")]); return; }
  await replyOrPush(event, [
    textMsg(`🟠 บิลรอตรวจ ${list.length} รายการ${list.length === 10 ? " (แสดง 10 รายการแรก)" : ""}\nปัดการ์ดซ้าย-ขวา`),
    { type: "flex", altText: `บิลรอตรวจ ${list.length} รายการ`, contents: list.length === 1 ? draftBubble(list[0]) : { type: "carousel", contents: list.map(draftBubble) } },
  ]);
}

async function handlePostback(event: any) {
  const params = new URLSearchParams(String(event?.postback?.data ?? ""));
  const id = params.get("d");
  const action = params.get("a");
  if (action === "reimg" || action === "noimg") {
    if (!(await canRegister(event?.source?.userId, event.source))) return;
    if (action === "noimg") { await replyOrPush(event, [textMsg("👍 ไม่อ่านซ้ำ")]); return; }
    const m = params.get("m");
    if (!m) return;
    try {
      const img = await downloadLineImage(m);
      await storeImage(img);
      await handleOrderInput(event, { image: img });
    } catch {
      await replyOrPush(event, [textMsg("โหลดรูปเดิมไม่ได้แล้ว (LINE เก็บไว้ไม่นาน) กรุณาส่งรูปใหม่อีกครั้ง")]);
    }
    return;
  }
  if (!id || !action) return;
  const userId = event?.source?.userId;
  // ปุ่มในร่างบิล (ส่งต่อ / แก้ข้อมูล / ใส่ราคา ฯลฯ) กดได้เฉพาะ CONFIRMERS / CHECKERS
  if (action !== "src" && !(await canRegister(userId, event.source))) {
    await replyOrPush(event, [textMsg(`⛔ ${await lineDisplayName(userId)} ไม่มีสิทธิ์กดปุ่มนี้ (เฉพาะคนที่ 1 และคนที่ 3)`)]);
    return;
  }
  const d = await getDraft(id);
  if (!d) { await replyOrPush(event, [textMsg("ไม่พบร่างนี้แล้ว")]); return; }
  if (chatIdOf(event?.source) !== d.chat_id) {
    // คนตรวจเปิดดูจากคำสั่ง "รอตรวจ" หรือการ์ดที่ส่งเข้าแชตส่วนตัว -> ย้ายร่างมาที่แชตนั้น
    if (!(userId && d.confirmed_by && await isChecker(userId, event.source))) return;
    Object.assign(d, await updateDraft(d.id, { chat_id: chatIdOf(event.source), line_id: userId }));
  } else if (isGroupChat(event?.source)) {
    // ในกลุ่ม: ทุกคนในกลุ่มที่ลงทะเบียนแล้วช่วยกันตรวจ/ใส่ราคา/บันทึกได้
    if (!(await isAllowed(event.source))) return;
  } else if (d.line_id !== userId) {
    await replyOrPush(event, [textMsg("⛔ เฉพาะคนที่ส่งรูปนี้เท่านั้นที่แก้หรือบันทึกได้")]);
    return;
  }
  if (d.step === "saved") { await replyOrPush(event, [textMsg("รายการนี้บันทึกไปแล้ว ✅ แก้ไขต่อได้ในเว็บ")]); return; }
  if (d.step === "cancelled") { await replyOrPush(event, [textMsg("รายการนี้ถูกยกเลิกไปแล้ว")]); return; }

  const src = event.source;
  if (action === "confirm" && !(await canConfirm(userId, src))) {
    await replyOrPush(event, [textMsg(`⛔ กดยืนยันได้เฉพาะ ${CONFIRMER_LABEL}${TWO_STEP ? ` หรือ ${CHECKER_LABEL}` : ""}\nช่วยตอบคำถามหรือใส่ราคาได้ตามปกติ`)]);
    return;
  }
  if (action === "save" && !(await canCheck(userId, src))) {
    await replyOrPush(event, [textMsg(TWO_STEP
      ? `⛔ กดเข้าระบบได้เฉพาะ ${CHECKER_LABEL}\nถ้ายังไม่ได้ยืนยัน ให้กด "✅ ยืนยัน ส่งให้ตรวจ" ก่อน`
      : `⛔ บันทึกได้เฉพาะ ${CONFIRMER_LABEL}\nช่วยตอบคำถามหรือใส่ราคาได้ตามปกติ`)]);
    return;
  }
  if ((action === "cancel" || (action === "dup" && params.get("v") === "no")) && !((await canConfirm(userId, src)) || (await canCheck(userId, src)))) {
    await replyOrPush(event, [textMsg(`⛔ ยกเลิกได้เฉพาะ ${CONFIRMER_LABEL}${TWO_STEP ? ` และ ${CHECKER_LABEL}` : ""}`)]);
    return;
  }

  switch (action) {
    case "save": {
      if (!draftReady(d)) {
        const { draft, question } = await askNext(d, userId);
        const msgs: unknown[] = [textMsg("ยังบันทึกไม่ได้ ข้อมูลยังไม่ครบ"), draftMessage(draft)];
        if (question) msgs.push(question);
        await replyOrPush(event, msgs);
        return;
      }
      const msg = await saveDraft(d, TWO_STEP ? await lineDisplayName(userId) : null);
      await replyOrPush(event, await savedMessages(d.id, msg));
      return;
    }
    case "confirm": {
      if (!readyToConfirm(d)) {
        const { draft, question } = await askNext(d, userId);
        const msgs: unknown[] = [textMsg("ยังยืนยันไม่ได้ ข้อมูลยังไม่ครบ"), draftMessage(draft)];
        if (question) msgs.push(question);
        await replyOrPush(event, msgs);
        return;
      }
      const name = await displayNameFor(userId, event.source);
      if (TWO_STEP && await isChecker(userId, event.source)) {
        // คนตรวจลงเอง (เช่น ศักดิ์สยาม) -> ถ้าครบแล้วเข้าระบบได้เลย ถ้ายังไม่มีราคาให้ใส่ก่อน
        if (draftReady(d)) {
          const msg = await saveDraft({ ...d, confirmed_by: name }, name);
          await replyOrPush(event, await savedMessages(d.id, msg));
          return;
        }
        const { draft, question } = await askNext(
          await updateDraft(d.id, { confirmed_by: name, confirmed_at: new Date().toISOString() }), userId);
        const msgs: unknown[] = [draftMessage(draft)];
        if (question) msgs.push(question);
        await replyOrPush(event, msgs);
        return;
      }
      const next = await updateDraft(d.id, { confirmed_by: name, confirmed_at: new Date().toISOString(), step: TWO_STEP ? "await_check" : "review" });
      // ส่งการ์ดไปหาคนตรวจในแชตส่วนตัว (ส่งครั้งเดียวรวมเป็น 1 ครั้ง ต่อคน)
      let sent = 0;
      let missing: string[] = [];
      if (TWO_STEP && NOTIFY_CHECKERS) {
        const found = await checkerIds();
        missing = found.missing;
        for (const checker of found.ids) {
          if (checker === chatIdOf(event.source)) continue;
          try {
            await linePost("push", {
              to: checker,
              messages: [
                textMsg(`📨 บิลรอตรวจ จาก ${name}\nเทียบกับต้นฉบับด้านล่าง${missingPrice(next) || skippedPrice(next) ? `\n💰 ยังไม่มีราคา ใส่ได้เลย หรือกดข้ามไว้ก่อนก็ได้` : ""}\nแล้วกด "✅ ตรวจผ่าน เข้าระบบ" (แก้ร้าน/วันครบกำหนดได้)`),
                ...(await sourceMessages(next)),
                draftMessage(next),
              ].slice(0, 5),
            });
            sent++;
          } catch (err) {
            console.error(`ส่งให้คนตรวจ ${checker} ไม่สำเร็จ (เพิ่มบอทเป็นเพื่อนหรือยัง?):`, err);
          }
        }
      }
      const note = missing.length
        ? `\n⚠️ ยังส่งหา ${missing.join(", ")} ไม่ได้ ให้คนนั้นพิมพ์อะไรก็ได้หาบอท (หรือในกลุ่ม) 1 ครั้งก่อน`
        : "";
      await replyOrPush(event, [
        textMsg(`📨 ${name} ยืนยันแล้ว${sent ? ` ส่งการ์ดให้ ${CHECKER_LABEL} ในแชตส่วนตัวแล้ว` : ` รอ ${CHECKER_LABEL} ตรวจ`}${note}`),
        draftMessage(next),
      ]);
      return;
    }
    case "edit":
      await replyOrPush(event, [editMenu(d)]);
      return;
    case "editf": {
      const f = params.get("f");
      if (f === "plate") {
        await updateDraft(d.id, { step: "await_plate", line_id: userId });
        await replyOrPush(event, [textMsg(`🚚 พิมพ์ทะเบียนรถที่ถูกต้อง\n(ตอนนี้: ${d.plate ?? "-"})\nหลายคันคั่นด้วย , เช่น 70-5623, 70-5624`)]);
      } else if (f === "items") {
        await updateDraft(d.id, { step: "await_items", line_id: userId });
        await replyOrPush(event, [
          textMsg("📦 พิมพ์รายการสินค้าใหม่ทั้งหมด บรรทัดละ 1 รายการ: สูตร ยี่ห้อ ตัน\nคัดลอกข้อความด้านล่างไปแก้แล้วส่งกลับได้เลย"),
          textMsg(itemsAsText(d) || "15-15-15 หัววัว 10"),
        ]);
      } else if (f === "shop") {
        await replyOrPush(event, [shopQuestion(await updateDraft(d.id, { step: "await_shop", line_id: userId }))]);
      } else if (f === "price") {
        await replyOrPush(event, [priceQuestion(await updateDraft(d.id, { step: "await_price", line_id: userId }))]);
      } else if (f === "tostock" || f === "tocustomer") {
        return await handlePostback({ ...event, postback: { data: pb({ d: d.id, a: f }) } });
      }
      return;
    }
    case "billdate": {
      const date = event?.postback?.params?.date;
      if (!date) return;
      const due = d.kind === "customer" && d.credit_days != null ? addDaysIso(date, d.credit_days) : d.due_date;
      const next = await updateDraft(d.id, { bill_date: date, due_date: due });
      const msgs: unknown[] = [textMsg(`✅ แก้วันที่บิลเป็น ${thaiDate(date)}${due && due !== d.due_date ? ` (ครบกำหนดเลื่อนเป็น ${thaiDate(due)})` : ""}`), draftMessage(next)];
      if (next.step === "await_due" && !next.due_date) msgs.push(await dueQuestion(next));
      await replyOrPush(event, msgs);
      return;
    }
    case "src": {
      const msgs = await sourceMessages(d);
      await replyOrPush(event, msgs.length ? msgs : [textMsg("ไม่พบรูป/ข้อความต้นฉบับของรายการนี้")]);
      return;
    }
    case "dupq":
      await replyOrPush(event, [dupQuestion(await updateDraft(d.id, { step: "await_dup", line_id: userId }))]);
      return;
    case "dup": {
      if (params.get("v") === "no") {
        await updateDraft(d.id, { step: "cancelled" });
        await replyOrPush(event, [textMsg("👍 ไม่ลงซ้ำ ยกเลิกร่างนี้แล้ว")]);
        return;
      }
      const { draft, question } = await askNext(await updateDraft(d.id, { dup_ok: true, step: "review" }), userId);
      const msgs: unknown[] = [textMsg("✅ รับทราบ ลงเป็นรายการใหม่"), draftMessage(draft)];
      if (question) msgs.push(question);
      await replyOrPush(event, msgs);
      return;
    }
    case "qtyq":
      await replyOrPush(event, [qtyQuestion(await updateDraft(d.id, { step: "await_qty", line_id: userId }))]);
      return;
    case "kindq":
      await replyOrPush(event, [kindQuestion(await updateDraft(d.id, { step: "await_kind", line_id: userId }))]);
      return;
    case "kind": {
      const v = params.get("v");
      let patch: Partial<Draft> = { kind_unsure: false, step: "review" };
      if (v === "stock") patch = { ...patch, kind: "stock", shop_name: null, due_date: null, credit_days: null };
      else {
        const history = await loadShopHistory();
        const candidates = matchShops(d.shop_raw, d.plate ? d.plate.split(",") : [], history);
        const best = pickShop(candidates);
        const h = best ? history.get(best.name) : undefined;
        const credit = typicalCredit(h);
        patch = {
          ...patch, kind: "customer", shop_candidates: candidates, shop_name: best?.name ?? null, shop_score: best?.score ?? null,
          items: refreshLastPrices(d.items, h),
        };
      }
      const { draft, question } = await askNext(await updateDraft(d.id, patch), userId);
      const msgs: unknown[] = [draftMessage(draft)];
      if (question) msgs.push(question);
      await replyOrPush(event, msgs);
      return;
    }
    case "brandq":
      await replyOrPush(event, [brandQuestion(await updateDraft(d.id, { step: "await_brand", line_id: userId }))]);
      return;
    case "brand":
      await answerBrand(event, d, params.get("v") ?? "");
      return;
    case "cancel":
      await updateDraft(d.id, { step: "cancelled" });
      await replyOrPush(event, [textMsg("❌ ยกเลิกร่างนี้แล้ว")]);
      return;
    case "price": {
      const next = await updateDraft(d.id, { step: "await_price", line_id: userId });
      const who = isGroupChat(event.source) ? `${await lineDisplayName(userId)} ` : "";
      await replyOrPush(event, [{ ...priceQuestion(next), text: `${who ? `👤 ${who}พิมพ์ราคาได้เลย\n` : ""}${priceQuestion(next).text}` }]);
      return;
    }
    case "shop":
      await replyOrPush(event, [shopQuestion(await updateDraft(d.id, { step: "await_shop", line_id: userId }))]);
      return;
    case "pick":
    case "rawshop": {
      const name = action === "pick" ? d.shop_candidates[Number(params.get("i"))]?.name : d.shop_raw;
      if (!name) return;
      await handleDraftAnswer(event, { ...d, step: "await_shop" }, name.replace(/(\.{2,}|…)\s*$/, "").trim());
      return;
    }
    case "due":
    case "credit": {
      const bill = d.bill_date ?? todayInBangkok();
      let date: string | undefined;
      if (action === "due") date = event?.postback?.params?.date;
      else {
        const c = Number(params.get("v"));
        if (Number.isFinite(c) && c >= 0) date = addDaysIso(bill, c);
      }
      if (!date) return;
      const credit = diffDays(bill, date);
      if (credit < 0) {
        await replyOrPush(event, [textMsg(`⚠️ วันครบกำหนดอยู่ก่อนวันที่บิล (${thaiDate(bill)}) กรุณาเลือกใหม่`), await dueQuestion(d)]);
        return;
      }
      const patch: Partial<Draft> = { due_date: date, credit_days: credit, bill_date: bill };
      if (d.step === "await_due") patch.step = "review";
      const { draft, question } = await askNext(await updateDraft(d.id, patch), userId);
      const msgs: unknown[] = [draftMessage(draft)];
      if (question) msgs.push(question);
      await replyOrPush(event, msgs);
      return;
    }
    case "tostock": {
      const next = await updateDraft(d.id, { kind: "stock", kind_unsure: false, step: "review" });
      await replyOrPush(event, [draftMessage(next)]);
      return;
    }
    case "tocustomer": {
      const history = await loadShopHistory();
      const candidates = matchShops(d.shop_raw, d.plate ? d.plate.split(",") : [], history);
      const next = await updateDraft(d.id, {
        kind: "customer", kind_unsure: false, shop_candidates: candidates, step: "await_shop",
      });
      await replyOrPush(event, [shopQuestion(next)]);
      return;
    }
  }
}

// รูป / ข้อความออเดอร์
//  - แชตส่วนตัว: อ่านรูปและข้อความออเดอร์
//  - กลุ่ม (GROUP_MODE): อ่านรูปทุกรูปที่ส่งในกลุ่มเอง ถ้าไม่ใช่ออเดอร์จะเงียบ
//    ข้อความออเดอร์ในกลุ่มอ่านเฉพาะเมื่อเปิด GROUP_TEXT_ORDERS
// คำสั่ง "ai จดให้หน่อย ..." : ส่งข้อความที่ตามมาให้ AI ตีความเอง แล้วส่งร่างบิลไปแชตส่วนตัวคนสั่ง
const NOTE_CMD = /^\s*(?:ai|a\.i\.|เอไอ|เอ ไอ)\s*(?:ช่วย)?\s*จด(?:ให้)?(?:หน่อย|ที|ด้วย)?(?:ครับ|ค่ะ|คะ|นะ|จ้า)?\s*[:：,]?\s*/i;

async function handleNoteCommand(event: any, rawText: string): Promise<boolean> {
  const m = rawText.match(NOTE_CMD);
  if (!m) return false;
  const src = event?.source ?? {};
  if (!src.userId) return false;
  const inGroup = isGroupChat(src);
  // เช็กสิทธิ์รายคน (อยู่ในกลุ่มที่ลงทะเบียนแล้วอย่างเดียวไม่พอ)
  if (!(await canRegister(src.userId, src))) {
    if (inGroup) await replyOrPush(event, [textMsg(`⛔ ${await lineDisplayName(src.userId)} ยังไม่มีสิทธิ์ใช้คำสั่ง "ai จดให้หน่อย"`)]);
    else await replyOrPush(event, [textMsg("⛔ บัญชีนี้ยังไม่มีสิทธิ์ใช้คำสั่งนี้\nถ้าได้รับรหัสจากผู้ดูแล ให้พิมพ์ /password ตามด้วยรหัส")]);
    return true;
  }
  const content = rawText.slice(m[0].length).trim();
  if (!content) {
    // สั่งอย่างเดียว -> รอจดข้อความถัดไปของคนนี้ (10 นาที) จดเสร็จแล้วหยุดเอง
    await admin.from(DRAFT_TABLE).update({ step: "cancelled" })
      .eq("line_id", src.userId).eq("chat_id", chatIdOf(src)).eq("source_text", NOTE_MARK).eq("step", "await_items");
    const { error } = await admin.from(DRAFT_TABLE).insert({
      line_id: src.userId, chat_id: chatIdOf(src), step: "await_items", kind: "customer", items: [], source_text: NOTE_MARK,
    });
    if (error) console.warn("เปิดโหมดจดไม่สำเร็จ:", error.message);
    await replyOrPush(event, [textMsg(`📝 พร้อมจดแล้ว พิมพ์หรือพูดข้อมูลมาได้เลย (ภายใน ${NOTE_WAIT_MIN} นาที)\nเช่น 46 ศูนย์ศูนย์ กระต่าย ทะเบียน สร.70-3492 เกษตรกิจ ออกบิลวันนี้\n\nจดเสร็จแล้วบอทจะหยุดเอง · พิมพ์ "ยกเลิก" เพื่อไม่จด`)]);
    return true;
  }
  const text = normFormulaSep(normThaiNumbers(content));
  console.log(`[NOTE] ${inGroup ? "กลุ่ม" : "ส่วนตัว"} :: ${content.slice(0, 120)} => ${text.slice(0, 120)}`);
  // ส่งผลไปแชตส่วนตัวของคนสั่งเสมอ
  const privateEvent = { ...event, replyToken: inGroup ? undefined : event.replyToken, source: { type: "user", userId: src.userId } };
  if (inGroup) {
    try {
      await linePost("push", { to: src.userId, messages: [textMsg(`📝 รับแล้ว กำลังจด:\n"${content.slice(0, 300)}"`)] });
    } catch (err) {
      console.warn("ส่งแชตส่วนตัวไม่ได้:", err);
      await replyOrPush(event, [textMsg(`📝 ${await lineDisplayName(src.userId)} ยังไม่ได้แอดบอทเป็นเพื่อน บอทเลยส่งร่างไปแชตส่วนตัวไม่ได้\nกรุณาแอดเพื่อนบอทก่อน แล้วสั่งใหม่อีกครั้ง`)]);
      return true;
    }
    await replyOrPush(event, [textMsg("📝 รับแล้ว ส่งร่างไปที่แชตส่วนตัว")]);
  }
  await handleOrderInput(privateEvent, { text });
  return true;
}

const NOTE_MARK = "__NOTE__";
const NOTE_WAIT_MIN = 10;

// มีคนสั่ง "ai จดให้หน่อย" แล้วกำลังรอข้อความถัดไปอยู่ไหม
async function pendingNote(src: any): Promise<any | null> {
  const { data } = await admin.from(DRAFT_TABLE).select("id, created_at")
    .eq("line_id", src.userId).eq("chat_id", chatIdOf(src)).eq("source_text", NOTE_MARK).eq("step", "await_items")
    .gte("created_at", new Date(Date.now() - NOTE_WAIT_MIN * 60000).toISOString())
    .order("created_at", { ascending: false }).limit(1);
  return data?.[0] ?? null;
}

async function handleRegistrationMessage(event: any, rawText: string): Promise<boolean> {
  if (event?.message?.type === "text" && NOTE_CMD.test(rawText)) return await handleNoteCommand(event, rawText);
  if (event?.message?.type === "text" && event?.source?.userId) {
    const note = await pendingNote(event.source);
    if (note) {
      await admin.from(DRAFT_TABLE).update({ step: "cancelled" }).eq("id", note.id); // จดครั้งเดียวแล้วหยุด
      if (/^\s*(ยกเลิก|ไม่จด|cancel)\s*$/i.test(rawText)) {
        await replyOrPush(event, [textMsg("❌ ยกเลิกการจดแล้ว")]);
        return true;
      }
      return await handleNoteCommand(event, `ai จด ${rawText}`);
    }
  }
  const wroteThaiFormula = thaiFormulaWritten(rawText);
  rawText = normFormulaSep(normThaiNumbers(rawText));
  const src = event?.source ?? {};
  if (!src.userId) return false;
  const inGroup = isGroupChat(src);
  if (inGroup && !GROUP_MODE) return false;
  if (!inGroup && src.type !== "user") return false;

  const isImage = event?.message?.type === "image";
  const looksLikeOrder = looksLikeOrderText(rawText) || wroteThaiFormula;
  const readText = looksLikeOrder && (!inGroup || GROUP_TEXT_ORDERS);
  const waiting = !isImage ? await waitingDraft(src.userId, chatIdOf(src)) : null;
  if (!isImage) {
    console.log(`[TEXT] ${inGroup ? "กลุ่ม" : "ส่วนตัว"} ดูเป็นออเดอร์=${looksLikeOrder} อ่าน=${readText} รอคำตอบ=${waiting?.step ?? "-"} :: ${rawText.slice(0, 80).replace(/\n/g, " / ")}`);
  }
  if (!isImage && !waiting && !readText) return false;

  if (!(await isAllowed(src)) || !(await canRegister(src.userId, src))) {
    if (!inGroup) {
      await replyOrPush(event, [textMsg(noRoleText(src.userId, await lineDisplayName(src.userId)))]);
    }
    return true; // ในกลุ่ม: คนที่ไม่มีสิทธิ์ส่ง เงียบไว้ (AI ไม่อ่าน)
  }

  if (isImage) {
    const img = await downloadLineImage(event.message.id);
    const seen = await findSeenImage(img.hash);
    if (seen) {
      const qr = (label: string, a: string) => ({ type: "action", action: { type: "postback", label, data: pb({ a, m: event.message.id }), displayText: label } });
      await replyOrPush(event, [textMsg(
        `🔁 รูปนี้เคยส่งมาแล้วเมื่อ ${whenText(seen.created_at)}\n(${seen.count} ออเดอร์: ${seen.shops.slice(0, 3).join(", ")})\n\nจะให้อ่านใหม่อีกครั้งไหม`,
        { items: [qr("🔁 อ่านใหม่", "reimg"), qr("ไม่ต้อง", "noimg")] },
      )]);
      return true;
    }
    await storeImage(img);
    await handleOrderInput(event, { image: img });
    return true;
  }
  if (waiting && (await handleDraftAnswer(event, waiting, rawText))) return true;
  if (readText) {
    await handleOrderInput(event, { text: rawText });
    return true;
  }
  return false;
}

// คำที่พิมพ์แล้วบอทจะส่งรายงานสรุปกลับมา
const REPORT_WORDS = ["รายงาน", "สรุป", "report"];
// คำที่พิมพ์แล้วบอทจะส่งปุ่มเปิดหน้าเว็บหลัก
const APP_WORDS = ["เว็บ", "หน้าเว็บ", "แอป", "เปิดแอป", "หน้างาน", "app", "web"];
// คำที่พิมพ์แล้วบอทจะบอกว่ามีคำสั่งอะไรบ้าง
const HELP_WORDS = ["คำสั่ง", "เมนู", "ช่วย", "help"];

function appLinkMessage() {
  if (!/^https:\/\//i.test(APP_URL)) {
    return { type: "text", text: "ยังไม่ได้ตั้งค่าลิงก์หน้าเว็บ (APP_URL) กรุณาแจ้งผู้ดูแลระบบ" };
  }
  return {
    type: "flex",
    altText: `เปิดหน้าเว็บ: ${APP_URL}`,
    contents: {
      type: "bubble",
      size: "kilo",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "16px",
        spacing: "sm",
        contents: [
          { type: "text", text: "📋 ลงทะเบียนตั๋วปุ๋ย", weight: "bold", size: "lg", color: COLOR.ink },
          { type: "text", text: "กดปุ่มด้านล่างเพื่อเปิดหน้าเว็บ", size: "sm", color: COLOR.muted, wrap: true },
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "12px",
        contents: [{
          type: "button",
          style: "primary",
          color: "#4A2E1F",
          action: { type: "uri", label: "เปิดหน้าเว็บ", uri: APP_URL },
        }],
      },
    },
  };
}

const HELP_TEXT =
  "📖 คำสั่งที่ใช้ได้\n\n" +
  "• ส่งรูปการ์ดยืนยัน/บิล → AI ช่วยลงทะเบียน (ในกลุ่มหรือแชตส่วนตัว)\n" +
  "• พิมพ์ออเดอร์ เช่น รถ 70-1234 15-15-15=10ตัน ร้าน ... → ลงทะเบียน (แชตส่วนตัว)\n" +
  "• รายงาน → สรุปบิลเลยกำหนด / ครบกำหนดวันนี้ / ใกล้ครบกำหนด\n" +
  "• รอตรวจ → ดูบิลที่ยืนยันแล้ว รอคนตรวจ\n" +
  "• เว็บ → ปุ่มเปิดหน้าเว็บลงทะเบียนตั๋วปุ๋ย\n" +
  "• /ออก → เลิกรับแจ้งเตือน\n" +
  "• คำสั่ง → ดูรายการคำสั่งนี้";

// Webhook:
//  - พิมพ์ "รายงาน" -> ส่งสรุปรายการเลยกำหนด / ครบกำหนดวันนี้ / ภายใน REMIND_DAYS วัน
//  - พิมพ์ "id"     -> ตอบ ID ของห้อง/กลุ่ม/ผู้ใช้ เพื่อนำไปใส่ LINE_TO
async function handleLineWebhook(rawBody: string, signature: string): Promise<Response> {
  if (!(await verifyLineSignature(rawBody, signature))) return json({ error: "bad signature" }, 401);
  const payload = JSON.parse(rawBody || "{}");
  const work = (async () => {
    try { await refreshRoleLabels(); } catch { /* ใช้ชื่อเริ่มต้น */ }
    for (const event of payload.events ?? []) {
      try {
        await handleLineEvent(event);
      } catch (err) {
        console.error("จัดการ event ไม่สำเร็จ:", err);
        if (event?.replyToken) {
          try { await replyOrPush(event, [textMsg(`❌ เกิดข้อผิดพลาด: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`)]); } catch { /* ignore */ }
        }
      }
    }
  })();
  // ตอบ LINE ทันที แล้วค่อยทำงานต่อเบื้องหลัง (AI อ่านรูปใช้เวลาหลายวินาที)
  const runtime = (globalThis as any).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(work);
  else await work;
  return json({ ok: true });
}

async function handleLineEvent(event: any) {
  {
    // ผูกชื่อ LINE ของคนยืนยัน/คนตรวจ กับบัญชี ตั้งแต่ครั้งแรกที่ทักบอท (บอทจะได้ส่งการ์ดหาได้)
    if (event?.source?.userId && (roleNames(CONFIRMERS).length || roleNames(CHECKERS).length)) {
      try {
        await hasRole(CONFIRMERS, event.source.userId, event.source);
        await hasRole(CHECKERS, event.source.userId, event.source);
      } catch { /* ไม่สำคัญ */ }
    }
    if (event.type === "follow") {
      await handleFollow(event);
      return;
    }

    if (event.type === "postback") {
      await handlePostback(event);
      return;
    }

    const rawText = String(event?.message?.text ?? "").trim();
    const text = rawText.toLowerCase();

    if (event.type === "message" && event.replyToken) {
      const pw = rawText.match(/^\/(password|รหัส)\s+(\S+)$/i);
      if (pw) {
        await handlePassword(event, pw[2]);
        return;
      }
      if (["/ออก", "/leave", "/stop"].includes(text)) {
        await handleLeave(event);
        return;
      }
    }

    if (event.type === "message" && APP_WORDS.includes(text) && event.replyToken) {
      await linePost("reply", { replyToken: event.replyToken, messages: [appLinkMessage()] });
      return;
    }

    if (event.type === "message" && HELP_WORDS.includes(text) && event.replyToken) {
      await linePost("reply", { replyToken: event.replyToken, messages: [{ type: "text", text: HELP_TEXT }] });
      return;
    }

    if (event.type === "message" && ["รอตรวจ", "ตรวจ", "check"].includes(text) && event.replyToken) {
      await handlePendingCheck(event);
      return;
    }

    if (event.type === "message" && REPORT_WORDS.includes(text) && event.replyToken) {
      if (!(await isAllowed(event.source ?? {}))) {
        await linePost("reply", {
          replyToken: event.replyToken,
          messages: [{ type: "text", text: "⛔ บัญชีนี้ไม่มีสิทธิ์ขอรายงาน" }],
        });
        return;
      }
      const today = todayInBangkok();
      const report = await buildReport(today);
      // ตอบกลับ (reply) ได้สูงสุด 5 ข้อความ และไม่นับโควตา
      await linePost("reply", { replyToken: event.replyToken, messages: buildMessages(report, today).slice(0, 5) });
      return;
    }

    const wantsId = event.type === "join" || ["id", "groupid", "ไอดี"].includes(text);
    if (!wantsId) {
      // ส่งรูป / พิมพ์ออเดอร์ / ตอบราคาหรือชื่อร้าน -> ระบบลงทะเบียนด้วย AI
      if (event.type === "message" && event.replyToken) await handleRegistrationMessage(event, rawText);
      return;
    }
    if (!event.replyToken) return;
    const src = event.source ?? {};
    const lines: string[] = [];
    if (src.userId) {
      const name = await displayNameFor(src.userId, src);
      lines.push(`👤 ชื่อบัญชี: ${name}`, `User ID: ${src.userId}`, "", "ใส่ใน Secrets แบบมีชื่อกำกับ:", `${src.userId}:${name}`);
    }
    if (src.groupId || src.roomId) {
      lines.push("", `${src.groupId ? "👥 Group ID" : "Room ID"} ของห้องนี้:`, String(src.groupId ?? src.roomId));
    }
    await linePost("reply", {
      replyToken: event.replyToken,
      messages: [{ type: "text", text: lines.join("\n") || "-" }],
    });
  }
}

// อนุญาตเฉพาะ cron (มี CRON_SECRET) หรือผู้ใช้ที่ล็อกอินในเว็บแอป
async function isAuthorized(req: Request): Promise<boolean> {
  const cron = req.headers.get("x-cron-secret") ?? "";
  if (CRON_SECRET && cron === CRON_SECRET) return true;
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data, error } = await admin.auth.getUser(token);
  return !error && !!data?.user;
}

// ---------------------------------------------------------------------
//  Entry
// ---------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const rawBody = await req.text();

  try {
    // 1) มาจาก LINE
    const lineSignature = req.headers.get("x-line-signature");
    if (lineSignature !== null) return await handleLineWebhook(rawBody, lineSignature);

    // 2) มาจาก cron หรือปุ่มในแอป
    if (!(await isAuthorized(req))) {
      // บอกสาเหตุคร่าว ๆ (ไม่เปิดเผยตัวรหัส) เพื่อช่วยหาปัญหา
      const sent = req.headers.get("x-cron-secret");
      const hint = !CRON_SECRET
        ? "ฟังก์ชันไม่เห็น CRON_SECRET: ยังไม่ได้ตั้งใน Secrets หรือชื่อสะกดผิด หรือยังไม่ได้กด Deploy ใหม่"
        : sent === null
        ? "คำขอไม่ได้ส่ง x-cron-secret มา"
        : sent.trim() === CRON_SECRET
        ? "รหัสมีเว้นวรรคเกินมา"
        : `รหัสไม่ตรงกัน (ใน Secrets ยาว ${CRON_SECRET.length} ตัวอักษร, ที่ส่งมายาว ${sent.length} ตัวอักษร)`;
      return json({ error: "unauthorized", hint }, 401);
    }

    let body: { mode?: string } = {};
    try { body = JSON.parse(rawBody || "{}"); } catch { /* ignore */ }
    const mode = body.mode === "preview" ? "preview" : "send";

    const today = todayInBangkok();
    const report = await buildReport(today);
    // นับบิลที่ต้องแจ้ง: ใกล้ครบ + ครบวันนี้ + เลยกำหนด + รอใส่ราคา (ไม่มีเลย = ไม่ส่ง)
    const count = report.overdue.length + report.today.length + report.upcoming.length + report.noPrice.length;

    if (!count && !SEND_WHEN_EMPTY) {
      return json({ sent: false, count: 0, today, message: "ไม่มีรายการที่ใกล้ครบกำหนดหรือเลยกำหนด" });
    }

    const messages = buildMessages(report, today);
    if (mode === "preview") return json({ sent: false, count, today, messages });

    if (!LINE_TOKEN) return json({ error: "ยังไม่ได้ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN" }, 500);
    const targets = await pushToAll(messages);
    if (targets === 0) return json({ error: "ยังไม่มีผู้รับ: ใส่ LINE_TO หรือให้คนลงทะเบียนด้วย /password" }, 500);

    // ปุ่มในแอปจะแสดง message เมื่อ sent=false จึงใช้ช่องนี้บอกกรณีวันนี้ไม่มีรายการ
    if (!count) {
      return json({
        sent: false,
        delivered: true,
        count: 0,
        today,
        message: "ส่งเข้า LINE แล้ว: วันนี้ไม่มีรายการใกล้ครบกำหนด",
      });
    }
    return json({ sent: true, delivered: true, count, today, targets: targets < 0 ? "all" : targets });
  } catch (err) {
    console.error(err);
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
