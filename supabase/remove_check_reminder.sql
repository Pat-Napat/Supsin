-- ยกเลิกการเตือนบิลรอตรวจทุก 3 ชม. (09:00 12:00 15:00)
-- รายงานประจำวัน 08:00 ยังทำงานตามเดิม
-- วิธีใช้: Supabase > SQL Editor > วางทั้งหมด > Run (รันซ้ำได้)
do $$
begin
  perform cron.unschedule('line-check-reminder');
exception when others then null;
end $$;

-- ตรวจดู: ควรเหลือแค่ line-due-reminder-daily
select jobid, jobname, schedule, active from cron.job;
