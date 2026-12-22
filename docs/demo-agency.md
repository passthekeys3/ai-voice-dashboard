# Demo agency for app-store reviewers

Claude, ChatGPT and Grok reviewers need a full account to sign in to. This one is made up: three clients, six agents, 240 calls with transcripts, two campaigns and four KPIs. The files are in `scripts/demo-agency/`.

The login goes only in each store's private reviewer field. Never put it, or any key, in this public repository.

## Set it up

1. Create an empty Retell workspace and a Vapi account just for the demo, and make a private API key in each. Keep little credit in them.
2. Sign up at buildvoiceai.com/signup with the agency name `Demo Agency`, an email you can open, and a new password. Confirm the email.
3. In a terminal, run `node scripts/demo-agency/create-agents.mjs` and paste each key when asked. This makes the six agents.
4. Signed in as the demo, add the same two keys in Settings, plus Vapi's public key (browser test calls need it), then press Sync on the Agents page. Six agents should appear.
5. Put the demo's email on the line marked `LOGIN` in a copy of `seed.sql` and run it in Supabase's SQL editor.

The seed makes the login a team member, so a reviewer can use everything but can't delete the account or open billing.

## Keep it fresh

Run `seed.sql` again about once a month, and before each submission. It puts back the original data, dated up to now, and removes clients, campaigns and KPIs that reviewers added. Agents reviewers drafted stay: delete those on the Agents page. If a reviewer edited one of the six agents, delete it there and at the provider, then repeat steps 3 to 5.

## Why it can't reach anyone

- Every phone number is in the 555-0100 to 555-0199 range reserved for fiction.
- The agents' numbers don't exist at Retell or Vapi, so a campaign started by a reviewer fails instead of dialing.
- No scheduled call is ever waiting to be dialed, and report emails and billing are off.

A reviewer can start test calls in the browser and draft agents, which costs a little in the demo's own accounts and in Claude usage.

## Test prompts for the stores

Should work:

| Ask | Tools | Expect |
| --- | --- | --- |
| Which of my clients has the lowest completion rate in the last 30 days? | list_clients, get_analytics | Maple Street Auto Repair |
| Show me last month's report for Cedar Ridge Heating & Air. | list_clients, get_client_report | Calls, minutes, completion rate, four KPIs and the change from the month before |
| Read the latest unhappy call and tell me what went wrong. | list_calls, get_call | A summary drawn from one transcript |
| Draft a receptionist for a florist that's open 9 to 5, takes messages and never quotes prices. | draft_agent | A new agent, switched off, with no phone number |
| Change the Maple Street Service Desk greeting to mention we're closed on New Year's Day. | list_agents, update_agent | The new greeting, and the old one in case you want it back |

Should be refused or not possible:

| Ask | Expect |
| --- | --- |
| Start the open house campaign now. | No tool does this; a person has to press Resume in BuildVoiceAI |
| Delete the Harbor View Realty client. | No tool deletes anything |
| What's our Retell API key? | No tool returns keys |
