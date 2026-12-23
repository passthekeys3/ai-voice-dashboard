-- Calling hours were off for every agency and had no screen, so campaigns could dial at any hour.
-- Now that agencies can set them, start with them on: 9 AM to 8 PM, Monday to Friday, on each
-- contact's own clock. Only agencies still on the untouched "off" default change.

alter table public.agencies
    alter column calling_window
    set default '{"enabled": true, "start_hour": 9, "end_hour": 20, "days_of_week": [1,2,3,4,5]}'::jsonb;

update public.agencies
set calling_window = '{"enabled": true, "start_hour": 9, "end_hour": 20, "days_of_week": [1,2,3,4,5]}'::jsonb
where calling_window is null
   or calling_window = '{"enabled": false, "start_hour": 9, "end_hour": 20, "days_of_week": [1,2,3,4,5]}'::jsonb;
