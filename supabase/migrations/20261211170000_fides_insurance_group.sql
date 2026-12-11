-- Fides Insurance Group (FIDES): a fourth solar system, set up like Elite
-- Financial Services and walled off from the others like they are from each
-- other.
--   * Contracting, the Quoter, Resources and Chat to start: the activity
--     tools (Today, Clients, Calendar, Growth, Team views) are off until a
--     super admin turns them on, for everyone (Manage Team → Tools in Fides
--     Insurance Group) or one person (Edit on their row).
--   * Contracting is its own, not BIG's: no BIG producer agreement or
--     contracting form. Its people submit their contracting profile, then
--     add a writing number from each of Fides's carriers as it arrives (any
--     one counts them as appointed).
--   * Its Resources start empty. Promotion submissions and urgent Chat help
--     go to its Super Managers.
-- Needs tool_switches (the quoter and tool_defaults columns). Safe to run again.

insert into public.solar_systems (short_name, name, email_name, notify_email, activity_tools_default, contracting, quoter, tool_defaults, writing_carriers)
values ('FIDES', 'Fides Insurance Group', 'Fides Insurance Group', null, false, false, true,
        '{"today":false,"clients":false,"calendar":false,"growth":false,"team":false}'::jsonb,
        array['AFLAC', 'Newbridge Term', 'Newbridge Final Expense', 'Corebridge', 'Royal Neighbors of America',
              'AMAM', 'CICA', 'Mountain Life', 'Guarantee Trust Life', 'Athene', 'Talcott Financial Group',
              'Allianz', 'InstaBrain', 'Fidelity Life', 'F&G', 'Nationwide'])
on conflict (short_name) do nothing;
