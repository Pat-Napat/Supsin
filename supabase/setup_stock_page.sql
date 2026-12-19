-- =====================================================================
--  หน้า "สต็อกร้านเรา" ในเว็บ: ให้คนที่ล็อกอินเว็บ ดู/เพิ่ม/แก้/ลบ ตาราง line_stock_in ได้
--  วิธีใช้: Supabase > SQL Editor > วางทั้งหมด > Run (รันซ้ำได้)
-- =====================================================================

-- คอลัมน์เพิ่ม: หมายเหตุ และเวลาที่แก้ไขล่าสุด
alter table public.line_stock_in add column if not exists note text;
alter table public.line_stock_in add column if not exists updated_at timestamptz;

-- สิทธิ์: เฉพาะผู้ใช้ที่ล็อกอินในเว็บ (คนนอกที่ไม่ได้ล็อกอินเข้าไม่ได้)
alter table public.line_stock_in enable row level security;
grant select, insert, update, delete on public.line_stock_in to authenticated;

drop policy if exists "stock_web_select" on public.line_stock_in;
drop policy if exists "stock_web_insert" on public.line_stock_in;
drop policy if exists "stock_web_update" on public.line_stock_in;
drop policy if exists "stock_web_delete" on public.line_stock_in;

create policy "stock_web_select" on public.line_stock_in for select to authenticated using (true);
create policy "stock_web_insert" on public.line_stock_in for insert to authenticated with check (true);
create policy "stock_web_update" on public.line_stock_in for update to authenticated using (true) with check (true);
create policy "stock_web_delete" on public.line_stock_in for delete to authenticated using (true);

-- ตรวจดู: ควรเห็น 4 policy
select policyname, cmd from pg_policies where tablename = 'line_stock_in';
