-- =====================================================================
--  หาบิลที่ "จำนวนตัน" ผิดปกติ (น่าจะเป็นราคาไปอยู่ในช่องจำนวน)
--  Supabase > SQL Editor > + > Create a new snippet > วาง > Run
--  ไฟล์นี้ "ดูอย่างเดียว" ไม่แก้ ไม่ลบข้อมูลใด ๆ
-- =====================================================================

-- 1) บิลลูกค้า (หน้าเว็บ)
select r.id, r.bill_date, r.shop_name, r.plate,
       p->>'formula' as สูตร, (p->>'qty')::numeric as จำนวนตัน, (p->>'price')::numeric as ราคา,
       r.total as ยอดรวม, r.note as หมายเหตุ
from public."fertilizer-app" r, jsonb_array_elements(r.products::jsonb) p
where (p->>'qty')::numeric > 300
   or ((p->>'price')::numeric > 0 and (p->>'price')::numeric < 1000)
order by r.bill_date desc;

-- 2) สต็อกร้านเรา
select s.id, s.bill_date, s.supplier, s.plate, i->>'formula' as สูตร, (i->>'qty')::numeric as จำนวนตัน
from public.line_stock_in s, jsonb_array_elements(s.items::jsonb) i
where (i->>'qty')::numeric > 300
order by s.bill_date desc;
