/** What each assistant tool does, for the help page. A test keeps the names in step with the real tools. */
export const TOOL_GUIDE = {
    reads: [
        { name: 'list_clients', does: 'Your clients, with their agents, calls and minutes this month' },
        { name: 'get_client_report', does: 'One client’s monthly report, with the same numbers as the report email' },
        { name: 'list_agents', does: 'Your voice agents, by client or provider' },
        { name: 'get_agent', does: 'One agent’s prompt, greeting, voice, model and phone numbers' },
        { name: 'list_calls', does: 'Calls by client, agent, status or date, with summaries' },
        { name: 'get_call', does: 'One call’s summary, outcome, scores and transcript' },
        { name: 'get_analytics', does: 'Call totals for the agency or one client over a period' },
        { name: 'list_campaigns', does: 'Outbound campaigns and their progress' },
        { name: 'list_phone_numbers', does: 'Your phone numbers and which agent answers each one' },
    ],
    writes: [
        { name: 'draft_agent', does: 'Writes a new agent from a description and saves it switched off, with no phone number' },
        { name: 'update_agent', does: 'Changes an agent’s prompt, greeting or voice. This applies to its next calls' },
        { name: 'create_client', does: 'Adds a client. No invitation is sent and no billing is set up' },
        { name: 'draft_campaign', does: 'Sets up an outbound campaign, saved paused. A person has to start it in BuildVoiceAI' },
    ],
};
