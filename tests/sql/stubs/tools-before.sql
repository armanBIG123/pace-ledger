-- Before the tool switches migration: Riley had activity tools turned off
-- and Casey turned on (the old single switch), to see them carried over.
update public.profiles set activity_tools = false where id = '44444444-4444-4444-4444-444444444444';
update public.profiles set activity_tools = true where id = '66666666-6666-6666-6666-666666666666';
