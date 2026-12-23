-- Fills the demo agency that app-store reviewers sign in to. Everyone in it is made up.
--
-- Before running: the agency exists (named exactly "Demo Agency", one login) and its six agents
-- from agents.mjs have been synced. Put that login's email on the line marked LOGIN.
--
-- Safe to run again, and worth doing monthly: it replaces the demo's own data with the same data
-- dated up to now. It stops without changing anything if the agency has calls it didn't create.
--
-- Nothing here can reach a real person: every phone number is in the 555-0100 to 555-0199 range
-- reserved for fiction, no scheduled call is ever 'pending', and report emails are off.

begin;

create temp table demo_login on commit drop as select 'demo-login@example.com'::text as email; -- LOGIN

-- Repeatable "random" number from 0 up to 1, so every run gives the same calls the same IDs and words
create or replace function pg_temp.r(n int, salt text) returns double precision language sql immutable as
$$ select ('x' || substr(md5(n || ':' || salt), 1, 8))::bit(32)::bigint / 4294967296.0 $$;
create or replace function pg_temp.pick(list text[], n int, salt text) returns text language sql immutable as
$$ select list[1 + floor(pg_temp.r(n, salt) * array_length(list, 1))::int] $$;
-- Same input, same ID. The two fixed characters make it a valid version 4 UUID, which the app checks.
create or replace function pg_temp.demo_id(what text) returns uuid language sql immutable as
$$ select overlay(overlay(md5('buildvoiceai-demo:' || what) placing '4' from 13) placing '8' from 17)::uuid $$;

create temp table demo_clients (name text, email text, slug text) on commit drop;
insert into demo_clients values
    ('Cedar Ridge Heating & Air', 'office@cedarridge.example', 'cedar-ridge-heating-air'),
    ('Harbor View Realty', 'hello@harborview.example', 'harbor-view-realty'),
    ('Maple Street Auto Repair', 'service@maplestreet.example', 'maple-street-auto-repair');

-- share: how many of every 100 calls the agent takes. items fill {item} in its scenarios.
create temp table demo_agents (name text, provider text, client text, direction text, share int, phone text, items text[]) on commit drop;
insert into demo_agents values
    ('Cedar Ridge Front Desk', 'retell', 'Cedar Ridge Heating & Air', 'inbound', 26, '+15125550101',
        array['the furnace is blowing cold air', 'the thermostat screen is blank', 'one bedroom never warms up', 'the outdoor unit is making a grinding noise', 'the system keeps shutting itself off']),
    ('Cedar Ridge Maintenance Reminders', 'vapi', 'Cedar Ridge Heating & Air', 'outbound', 12, '+15125550102', array['tune-up']),
    ('Harbor View Listings Line', 'retell', 'Harbor View Realty', 'inbound', 22, '+12105550103',
        array['the three-bedroom on Alder Lane', 'the townhouse on Quarry Street', 'the ranch house on Willow Bend', 'the two-bedroom condo on Pearl Avenue']),
    ('Harbor View Open House Follow-up', 'retell', 'Harbor View Realty', 'outbound', 10, '+12105550104',
        array['the house on Alder Lane', 'the townhouse on Quarry Street', 'the ranch house on Willow Bend']),
    ('Maple Street Service Desk', 'retell', 'Maple Street Auto Repair', 'inbound', 20, '+15125550105',
        array['2019 Honda CR-V', '2016 Ford F-150', '2021 Toyota Camry', '2014 Subaru Outback', '2018 Mazda 3']),
    ('Maple Street Estimate Follow-up', 'vapi', 'Maple Street Auto Repair', 'outbound', 10, '+15125550106',
        array['brake', 'suspension', 'water pump', 'timing belt']);

-- weight: how often the scenario comes up for its agent. {name} {first} {day} {time} {item} are filled in per call.
create temp table demo_scenarios (
    agent text, weight int, outcome text, sentiment text, score int, lead int, secs int,
    topics text[], objections text[], actions text[], summary text, transcript text
) on commit drop;
insert into demo_scenarios values
('Cedar Ridge Front Desk', 5, 'appointment_booked', 'positive', 90, 88, 165,
 array['repair visit', 'scheduling', 'diagnostic fee'], '{}', array['Send a technician {day} at {time}'],
 '{name} called because {item}. The agent explained the $89 diagnostic fee and booked a repair visit for {day} at {time}.',
$t$Agent: Thanks for calling Cedar Ridge Heating and Air. How can I help?
User: Hi, I've got a problem with my heating. {item}.
Agent: Sorry to hear that. Do you still have some heat in the house, or is it out completely?
User: There's some heat, it's just not right.
Agent: Understood. I can book a repair visit. It starts with an $89 diagnostic fee, which comes off the repair if you go ahead. What day suits you?
User: Could you do {day}?
Agent: Yes. Would {time} work?
User: That's perfect.
Agent: Can I take your name and the best number to reach you?
User: It's {name}, and this number is fine.
Agent: Thanks, {first}. That's a repair visit on {day} at {time}. The technician will call when they're on the way. Anything else?
User: No, that's everything. Thank you.
Agent: You're welcome. Stay warm.$t$),
('Cedar Ridge Front Desk', 2, 'appointment_booked', 'positive', 87, 94, 205,
 array['new system', 'free estimate', 'financing'], array['Worried about the total cost'], array['Prepare an estimate for {day} at {time}', 'Bring financing options'],
 '{name} wants to replace an 18-year-old heating system. The agent booked a free estimate for {day} at {time} and noted a question about financing.',
$t$Agent: Thanks for calling Cedar Ridge Heating and Air. How can I help?
User: I think it's time to replace our whole system. It's about eighteen years old.
Agent: That's a good run for a system. We can come out and give you a free estimate. Is it heating only, or heating and cooling?
User: Both. I'm a bit nervous about the price, honestly.
Agent: That makes sense. The estimate is free and there's no obligation. The estimator can go through a few options with you.
User: Do you offer financing?
Agent: I don't have those details, but I'll note it so the estimator brings the options. What day works for you?
User: {day}, if you can.
Agent: I have {time} on {day}. Shall I book that?
User: Yes please. It's {name}.
Agent: Thanks, {first}. You're booked for a free estimate on {day} at {time}.
User: Great, thanks.$t$),
('Cedar Ridge Front Desk', 1, 'callback_requested', 'negative', 58, 60, 125,
 array['technician running late', 'complaint'], array['Technician did not arrive in the time window'], array['Dispatcher to call {name} back today'],
 '{name} was unhappy that a technician had not arrived in the agreed window. The agent apologized and passed it to the dispatcher for a call back today.',
$t$Agent: Thanks for calling Cedar Ridge Heating and Air. How can I help?
User: I've been waiting all morning and nobody has turned up.
Agent: I'm sorry about that. Can I take your name so I can pass this to the dispatcher?
User: {name}. They said between eight and ten.
Agent: Thank you, {first}. I can't see where the technician is, but I'll mark this as urgent and ask the dispatcher to call you. Is this the best number?
User: Yes. I took time off work for this.
Agent: I understand, and I'm sorry for the wasted time. The dispatcher will call you back today.
User: Fine. Thanks.$t$),
('Cedar Ridge Front Desk', 2, 'info_requested', 'neutral', 78, 45, 70,
 array['opening hours', 'service area'], '{}', '{}',
 'The caller asked about Saturday hours. The agent gave the hours and offered to book, but the caller wanted to check their calendar first.',
$t$Agent: Thanks for calling Cedar Ridge Heating and Air. How can I help?
User: Quick question, are you open on Saturdays?
Agent: Yes, nine to one on Saturdays, and eight to six Monday to Friday.
User: And if my heat goes out at night?
Agent: Emergency visits are available any time. Would you like to book something now?
User: Not yet, I need to check my calendar. Thanks.
Agent: No problem. Call any time.$t$),
('Cedar Ridge Maintenance Reminders', 5, 'appointment_booked', 'positive', 89, 85, 110,
 array['yearly tune-up', 'scheduling'], '{}', array['Tune-up {day} at {time}'],
 '{name} agreed to a yearly tune-up and booked it for {day} at {time}.',
$t$Agent: Hi, this is the AI assistant from Cedar Ridge Heating and Air. Is now an okay time to talk about your yearly tune-up?
User: Oh, sure. Is it that time already?
Agent: It is. It takes about an hour. Would you like to book it?
User: Yes, let's get it done. Can you do {day}?
Agent: {day} works. How about {time}?
User: Perfect.
Agent: Great, {first}. Your tune-up is booked for {day} at {time}.
User: Thanks for the reminder.$t$),
('Cedar Ridge Maintenance Reminders', 3, 'callback_requested', 'neutral', 70, 55, 45,
 array['yearly tune-up', 'call back'], array['Bad time to talk'], array['Call {name} back on {day}'],
 '{name} was busy and asked for a call back on {day}.',
$t$Agent: Hi, this is the AI assistant from Cedar Ridge Heating and Air. Is now an okay time to talk about your yearly tune-up?
User: Not really, I'm at work.
Agent: No problem. When would be better?
User: Try me on {day}, in the afternoon.
Agent: Will do, {first}. Have a good day.$t$),
('Cedar Ridge Maintenance Reminders', 1, 'no_outcome', 'negative', 52, 5, 30,
 array['do not call request'], array['Does not want calls'], array['Keep {name} off reminder calls'],
 '{name} asked not to be called again. The agent apologized and confirmed they would be taken off the list.',
$t$Agent: Hi, this is the AI assistant from Cedar Ridge Heating and Air. Is now an okay time to talk about your yearly tune-up?
User: Please don't call me about this again.
Agent: I'm sorry to have bothered you, {first}. I'll make sure you're taken off the list. Goodbye.$t$),
('Harbor View Listings Line', 5, 'appointment_booked', 'positive', 92, 90, 190,
 array['showing', 'scheduling', 'mortgage pre-approval'], '{}', array['Showing {day} at {time}', 'Send {name} the listing details'],
 '{name} asked about {item} and booked a showing for {day} at {time}. They are pre-approved and not working with an agent yet.',
$t$Agent: Harbor View Realty, thanks for calling. Are you asking about a listing?
User: Yes, I'm interested in {item}. Is it still available?
Agent: It's still listed. Would you like to see it?
User: I would. We're already pre-approved, so we can move quickly.
Agent: Good to know. Showings run Monday to Saturday between ten and six. What day is best?
User: {day}?
Agent: I can do {time} on {day}. Does that work?
User: Yes, that's great.
Agent: And are you working with an agent already?
User: No, not yet.
Agent: Thanks. Can I take your name?
User: {name}.
Agent: You're all set, {first}. The showing is on {day} at {time}, and one of our agents will meet you there.
User: Looking forward to it.$t$),
('Harbor View Listings Line', 3, 'info_requested', 'neutral', 76, 55, 95,
 array['listing details', 'HOA fees'], array['Question the agent could not answer'], array['Agent to send HOA fees for {item}'],
 '{name} asked about HOA fees for {item}. The agent did not have the figure and took a message for a human agent.',
$t$Agent: Harbor View Realty, thanks for calling. Are you asking about a listing?
User: Yes, {item}. Do you know what the HOA fees are?
Agent: I don't have that figure, and I don't want to guess. I can ask one of our agents to send it to you.
User: Sure, that works.
Agent: Can I take your name, and is this the best number?
User: {name}, and yes.
Agent: Thanks, {first}. An agent will get back to you with the fees. Would you like to book a showing as well?
User: Let me see the numbers first.
Agent: Of course.$t$),
('Harbor View Listings Line', 1, 'objection_raised', 'neutral', 68, 48, 130,
 array['price', 'budget', 'other listings'], array['Price is above budget'], array['Send {name} similar homes at a lower price'],
 '{name} liked {item} but said it was over budget. The agent offered to have an agent send similar homes that cost less.',
$t$Agent: Harbor View Realty, thanks for calling. Are you asking about a listing?
User: I saw {item}. It's lovely, but it's more than we wanted to spend.
Agent: Understood. What price range would be comfortable, and how many bedrooms do you need?
User: At least two bedrooms, and I'd want to be about ten percent lower.
Agent: I'll ask one of our agents to send you similar homes in that range. What's your name?
User: {name}.
Agent: Thanks, {first}. They'll be in touch.
User: Great, thank you.$t$),
('Harbor View Open House Follow-up', 3, 'appointment_booked', 'positive', 88, 91, 120,
 array['open house feedback', 'second showing'], '{}', array['Second showing {day} at {time}'],
 '{name} liked {item} and booked a second showing for {day} at {time}.',
$t$Agent: Hi, this is the AI assistant from Harbor View Realty. Thanks for coming to our open house. Do you have a minute?
User: Sure.
Agent: What did you think of {item}?
User: We loved it. We'd like to see it again without the crowd.
Agent: Happy to set that up. What day suits you?
User: {day} would be good.
Agent: Would {time} work?
User: Yes.
Agent: You're booked, {first}. {day} at {time}.$t$),
('Harbor View Open House Follow-up', 3, 'objection_raised', 'neutral', 72, 52, 100,
 array['open house feedback', 'home requirements'], array['Yard is too small'], array['Send {name} homes with a bigger yard'],
 '{name} said the yard at {item} was too small. The agent noted what they want so an agent can send matches.',
$t$Agent: Hi, this is the AI assistant from Harbor View Realty. Thanks for coming to our open house. Do you have a minute?
User: Yeah, go ahead.
Agent: What did you think of {item}?
User: Nice inside, but the yard was too small for us.
Agent: Thanks, that helps. What would you like instead?
User: Same size house with a bigger yard. We have two dogs.
Agent: Got it. I'll ask an agent to send you some matches, {first}.
User: Sounds good.$t$),
('Harbor View Open House Follow-up', 2, 'callback_requested', 'neutral', 66, 58, 40,
 array['open house feedback', 'call back'], array['Bad time to talk'], array['Call {name} back on {day}'],
 '{name} was driving and asked for a call back on {day}.',
$t$Agent: Hi, this is the AI assistant from Harbor View Realty. Thanks for coming to our open house. Do you have a minute?
User: I'm driving right now. Can you try me on {day}?
Agent: Of course. Drive safely, {first}.$t$),
('Maple Street Service Desk', 5, 'appointment_booked', 'positive', 91, 84, 135,
 array['drop-off', 'inspection', 'warning light'], '{}', array['Inspect the {item} on {day}'],
 '{name} has a warning light on a {item}. The agent explained the $120 inspection and booked a drop-off for {day} at 7:30 AM.',
$t$Agent: Maple Street Auto Repair, how can I help?
User: The check engine light came on in my car this morning.
Agent: Okay. What's the year, make and model?
User: It's a {item}.
Agent: Is it driving normally otherwise?
User: Seems fine, just the light.
Agent: We'd start with a full inspection, which is $120. Would you like to drop it off?
User: Yes, can I bring it in on {day}?
Agent: Yes, drop-off is from seven thirty. What's your name?
User: {name}.
Agent: Thanks, {first}. We'll see you and the {item} on {day} at seven thirty.$t$),
('Maple Street Service Desk', 3, 'callback_requested', 'neutral', 71, 40, 65,
 array['repair status', 'call back'], array['Wanted an answer right away'], array['Technician to call {name} about the {item} today'],
 '{name} asked whether the {item} in the shop is ready. The agent took a message for a technician to call back the same day.',
$t$Agent: Maple Street Auto Repair, how can I help?
User: I'm checking whether my {item} is ready. I dropped it off yesterday.
Agent: I can't see the shop's progress, but I'll ask a technician to call you today. What's your name?
User: {name}. I was hoping to know now, I need it for work.
Agent: I understand. I'll add that it's needed for work. Is this the best number?
User: Yes.
Agent: Thanks, {first}. You'll hear from us today.$t$),
('Maple Street Service Desk', 2, 'info_requested', 'positive', 82, 50, 55,
 array['oil change', 'price'], '{}', '{}',
 'The caller asked the price of an oil change. The agent said $59 and about 45 minutes, and offered to book.',
$t$Agent: Maple Street Auto Repair, how can I help?
User: How much is an oil change?
Agent: It's $59 and takes about forty-five minutes. Would you like to book one?
User: I'll call back once I know my week. Thanks.
Agent: Sounds good.$t$),
('Maple Street Service Desk', 1, 'appointment_booked', 'neutral', 85, 89, 150,
 array['brakes', 'tow', 'safety'], '{}', array['Arrange a tow for the {item}', 'Inspect the brakes first'],
 '{name} said the brakes on a {item} felt soft. The agent told them not to drive it and offered to arrange a tow for {day}.',
$t$Agent: Maple Street Auto Repair, how can I help?
User: My brakes feel really soft, like the pedal goes to the floor.
Agent: Please don't drive it. That could be unsafe. What car is it?
User: A {item}.
Agent: I can ask the shop to arrange a tow. Is the car at home?
User: It's in my driveway.
Agent: Good, leave it there. What's your name?
User: {name}. Could you do {day}?
Agent: I'll put in the request for {day}, {first}, and someone will call to confirm the time.
User: Thank you, I appreciate that.$t$),
('Maple Street Estimate Follow-up', 3, 'sale_completed', 'positive', 90, 95, 95,
 array['estimate', 'approval', 'drop-off'], '{}', array['Order parts for the {item} repair', 'Drop-off {day} at 7:30 AM'],
 '{name} approved the {item} repair estimate and will drop the car off on {day}.',
$t$Agent: Hi, this is the AI assistant from Maple Street Auto Repair, calling about the estimate we sent you. Is this a good time?
User: Yes, I was about to call you.
Agent: Did you have any questions about the {item} repair?
User: No, it looks fair. Let's go ahead.
Agent: Great. What day would you like to drop it off?
User: {day}.
Agent: You're set for {day} from seven thirty, {first}.$t$),
('Maple Street Estimate Follow-up', 3, 'objection_raised', 'negative', 62, 44, 115,
 array['estimate', 'price', 'repair options'], array['Estimate is more than expected'], array['Technician to explain what is urgent on the {item} estimate'],
 '{name} thought the {item} estimate was too high. The agent offered a call from a technician to explain what is urgent and what can wait.',
$t$Agent: Hi, this is the AI assistant from Maple Street Auto Repair, calling about the estimate we sent you. Is this a good time?
User: I guess. It's a lot more than I expected.
Agent: I understand. Is it the total, or one part of it?
User: The total. I don't know if I need all of the {item} work right now.
Agent: That's a fair question. A technician can call and explain what's urgent and what can wait. Would that help?
User: Yeah, okay.
Agent: Thanks, {first}. I'll set that up.$t$),
('Maple Street Estimate Follow-up', 2, 'no_outcome', 'neutral', 60, 20, 25,
 array['voicemail'], '{}', array['Try {name} again on {day}'],
 'The call went to voicemail. The agent left a short message about the estimate.',
$t$User: You've reached {name}. Leave a message after the tone.
Agent: Hi {first}, this is the AI assistant from Maple Street Auto Repair, calling about the estimate we sent you. Please call us back when you have a moment. Thanks.$t$);

do $seed$
declare
    total_calls constant int := 240;
    login uuid;
    agency uuid;
    problem text;
    started timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc' - interval '2 months';
    first_names text[] := array['Dana', 'Marcus', 'Priya', 'Elena', 'Tom', 'Grace', 'Omar', 'Hannah', 'Victor', 'Leah', 'Sam', 'Nadia', 'Chris', 'Iris', 'Ben', 'Rosa'];
    last_names text[] := array['Whitfield', 'Okafor', 'Lindgren', 'Castillo', 'Brandt', 'Nakamura', 'Doyle', 'Pereira', 'Hollis', 'Mercer', 'Vance', 'Salazar'];
begin
    select p.id, p.agency_id into login, agency
    from profiles p join agencies a on a.id = p.agency_id join demo_login d on lower(d.email) = lower(p.email)
    where a.name = 'Demo Agency';

    if agency is null then
        raise exception 'No login with that email belongs to an agency named "Demo Agency".';
    end if;
    if (select count(*) from profiles where agency_id = agency) <> 1 then
        raise exception 'That agency has more than one login, so it may not be the demo.';
    end if;
    if exists (select 1 from calls c join agents a on a.id = c.agent_id
               where a.agency_id = agency and c.external_id not like 'demo-call-%') then
        raise exception 'That agency has calls this script did not create.';
    end if;
    if exists (select 1 from agencies where id = agency and (stripe_customer_id is not null or stripe_connect_account_id is not null)) then
        raise exception 'That agency is connected to Stripe, so it may not be the demo.';
    end if;
    select string_agg(d.name, ', ') into problem
    from demo_agents d
    where (select count(*) from agents a where a.agency_id = agency and a.name = d.name and a.provider = d.provider) <> 1;
    if problem is not null then
        raise exception 'These agents are missing or duplicated: %. Run create-agents.mjs, then sync.', problem;
    end if;

    -- Full access that never expires. Members can use everything but can't delete the agency or open billing.
    update agencies set subscription_status = 'active', subscription_price_id = 'beta_agency', is_beta = true,
        beta_ends_at = null, subscription_current_period_end = null
    where id = agency;
    update profiles set role = 'agency_member', full_name = 'Demo Reviewer' where id = login;

    -- Start clean. Agents stay, because they are real ones at Retell and Vapi.
    delete from calls c using agents a where a.id = c.agent_id and a.agency_id = agency;
    delete from scheduled_calls where agency_id = agency;
    delete from call_campaigns where agency_id = agency;
    delete from custom_kpis where agency_id = agency;
    delete from phone_numbers where agency_id = agency;
    delete from do_not_call_numbers where agency_id = agency;
    update agents set client_id = null where agency_id = agency;
    delete from clients where agency_id = agency;

    insert into clients (id, agency_id, name, email, slug, created_at)
    select pg_temp.demo_id(name), agency, name, email, slug, started - interval '20 days' from demo_clients;

    update agents a set client_id = pg_temp.demo_id(d.client), is_active = true
    from demo_agents d where a.agency_id = agency and a.name = d.name and a.provider = d.provider;

    -- No external_id, so the nightly sync knows these aren't at Retell or Vapi and leaves them alone
    insert into phone_numbers (id, agency_id, phone_number, nickname, provider, status, agent_id, inbound_agent_id, outbound_agent_id, monthly_cost_cents)
    select pg_temp.demo_id(d.phone), agency, d.phone, d.name, d.provider, 'active', a.id, a.id, a.id,
        case d.provider when 'retell' then 200 else 0 end
    from demo_agents d join agents a on a.agency_id = agency and a.name = d.name and a.provider = d.provider;

    insert into do_not_call_numbers (agency_id, phone, source, reason)
    values (agency, '+15125550199', 'manual', 'Asked not to be called');

    insert into custom_kpis (id, agency_id, name, description, metric, field, filters, position) values
        (pg_temp.demo_id('kpi-1'), agency, 'Appointments booked', 'Calls that ended with a booking', 'count', null, '{"outcomes": ["appointment_booked"]}', 0),
        (pg_temp.demo_id('kpi-2'), agency, 'Booking rate', 'Share of calls that ended with a booking', 'percentage', null, '{"outcomes": ["appointment_booked"]}', 1),
        (pg_temp.demo_id('kpi-3'), agency, 'Call backs requested', 'People waiting to hear from the business', 'count', null, '{"outcomes": ["callback_requested"]}', 2),
        (pg_temp.demo_id('kpi-4'), agency, 'Average call score', 'How well the agent handled its calls', 'average', 'call_score', '{}', 3);

    insert into calls (id, agent_id, client_id, external_id, provider, status, direction, duration_seconds, cost_cents,
        from_number, to_number, transcript, summary, sentiment, topics, objections, call_score, metadata,
        started_at, ended_at, created_at)
    with numbered as (
        select n, started + (now() - interval '1 day' - started) * ((n - pg_temp.r(n, 'when')) / total_calls) as moment,
               pg_temp.r(n, 'agent') * 100 as roll
        from generate_series(1, total_calls) n
    ), timed as (
        -- Business hours in Texas, and no Sundays
        select n, roll, date_trunc('day', moment at time zone 'utc') at time zone 'utc'
               + make_interval(days => case when extract(dow from moment at time zone 'utc') = 0 then 1 else 0 end,
                               secs => 15 * 3600 + floor(pg_temp.r(n, 'hour') * 8 * 3600)) as at
        from numbered
    ), ranges as (
        select d.*, sum(share) over (order by phone) - share as low, sum(share) over (order by phone) as high from demo_agents d
    ), placed as (
        select t.n, least(t.at, now() - interval '20 minutes') as at, g.*,
            -- Something for a reviewer to find: this agent has reached fewer people lately
            pg_temp.r(t.n, 'fail') < case when g.name = 'Maple Street Estimate Follow-up' and t.at > now() - interval '30 days' then 0.4 else 0.05 end as failed
        from timed t join ranges g on t.roll >= g.low and t.roll < g.high
    ), scenario_ranges as (
        select s.*, sum(weight) over w - weight as low, sum(weight) over w as high, sum(weight) over (partition by agent) as all_weights
        from demo_scenarios s window w as (partition by agent order by summary)
    ), written as (
        select p.*, s.outcome, s.sentiment, s.score, s.lead, s.secs, s.topics, s.objections, s.actions, s.summary, s.transcript,
            pg_temp.pick(first_names, p.n, 'first') || ' ' || pg_temp.pick(last_names, p.n, 'last') as person,
            pg_temp.pick(array['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], p.n, 'day') as weekday,
            pg_temp.pick(array['10:00 AM', '11:30 AM', '1:00 PM', '2:30 PM', '4:00 PM'], p.n, 'time') as slot,
            pg_temp.pick(p.items, p.n, 'item') as item,
            pg_temp.pick(array['+15125550', '+17375550', '+12105550'], p.n, 'area') || (107 + floor(pg_temp.r(p.n, 'number') * 90)::int) as caller
        from placed p join scenario_ranges s on s.agent = p.name
            and pg_temp.r(p.n, 'scenario') * s.all_weights >= s.low and pg_temp.r(p.n, 'scenario') * s.all_weights < s.high
    ), final as (
        select w.*, case when failed then 0 else greatest(12, round(secs * (0.8 + 0.4 * pg_temp.r(n, 'secs'))))::int end as took,
            least(100, greatest(0, score + round((pg_temp.r(n, 'score') - 0.5) * 12)))::int as scored,
            least(100, greatest(0, lead + round((pg_temp.r(n, 'lead') - 0.5) * 12)))::int as led
        from written w
    ), filled as (
        select f.*, x.*
        from final f, lateral (
            select
                -- A sentence that starts with the item needs a capital letter
                replace(replace(replace(replace(replace(replace(f.transcript, '{first}', split_part(f.person, ' ', 1)), '. {item}', '. ' || upper(left(f.item, 1)) || substr(f.item, 2)),
                    '{item}', f.item), '{name}', f.person), '{day}', f.weekday), '{time}', f.slot) as words,
                replace(replace(replace(replace(f.summary, '{item}', f.item), '{name}', f.person), '{day}', f.weekday), '{time}', f.slot) as gist,
                (select coalesce(jsonb_agg(replace(replace(replace(replace(a, '{item}', f.item), '{name}', f.person), '{day}', f.weekday), '{time}', f.slot)), '[]')
                 from unnest(f.actions) a) as todo
        ) x
    )
    select pg_temp.demo_id('call-' || n), a.id, pg_temp.demo_id(f.client), 'demo-call-' || lpad(n::text, 4, '0'), f.provider,
        case when failed then 'failed' else 'completed' end, f.direction, took, round(took / 60.0 * 11)::int,
        case when f.direction = 'inbound' then caller else f.phone end, case when f.direction = 'inbound' then f.phone else caller end,
        case when failed then null else words end, case when failed then null else gist end, case when failed then null else f.sentiment end,
        case when failed then null else f.topics end, case when failed then null else f.objections end, case when failed then null else scored end,
        case when failed then '{}'::jsonb else jsonb_build_object('ai_analysis', jsonb_build_object(
            'call_outcome', outcome, 'lead_score', led, 'action_items', todo,
            'sentiment_score', case f.sentiment when 'positive' then 88 when 'neutral' then 55 else 22 end)) end,
        at, at + make_interval(secs => took), at
    from filled f join agents a on a.agency_id = agency and a.name = f.name and a.provider = f.provider;

    insert into call_campaigns (id, agency_id, agent_id, from_number_id, name, status, calls_per_batch, total_contacts, starts_at, created_by, created_at)
    select pg_temp.demo_id(c.title), agency, a.id, pg_temp.demo_id(d.phone), c.title, c.state, 6, c.contacts, now() + c.starts, login, now() - c.made
    from (values
        ('Yearly tune-up reminders', 'Cedar Ridge Maintenance Reminders', 'active', 24, interval '-9 days', interval '10 days'),
        ('Open house invitations', 'Harbor View Open House Follow-up', 'paused', 18, interval '3 days', interval '1 day')
    ) as c(title, agent, state, contacts, starts, made)
    join demo_agents d on d.name = c.agent
    join agents a on a.agency_id = agency and a.name = d.name and a.provider = d.provider;

    -- One row per contact. 'paused' rows are only dialed if someone resumes the campaign.
    insert into scheduled_calls (agency_id, agent_id, campaign_id, from_number_id, to_number, contact_name, scheduled_at, status,
        completed_at, error_message, trigger_source, lead_timezone, created_by, metadata)
    select agency, c.agent_id, c.id, c.from_number_id, left(n.phone_number, 5) || '5550' || (110 + i),
        pg_temp.pick(first_names, i, c.name) || ' ' || pg_temp.pick(last_names, i, c.name),
        c.starts_at + make_interval(mins => 5 * ((i - 1) / 6)),
        case when c.status = 'paused' then 'paused' when i in (7, 19) then 'failed' else 'completed' end,
        case when c.status <> 'paused' then c.starts_at + make_interval(mins => 5 * ((i - 1) / 6) + 2) end,
        case when c.status <> 'paused' and i in (7, 19) then 'No answer' end,
        'campaign', 'America/Chicago', login, jsonb_build_object('campaign_id', c.id)
    from call_campaigns c join phone_numbers n on n.id = c.from_number_id, generate_series(1, c.total_contacts) i
    where c.agency_id = agency;
end
$seed$;

commit;
