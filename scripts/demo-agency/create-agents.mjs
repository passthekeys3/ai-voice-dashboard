/**
 * Creates the demo agency's six agents in its own Retell and Vapi accounts.
 *
 *   node scripts/demo-agency/create-agents.mjs
 *
 * Asks for the two API keys. They are not shown, saved or passed on. Agents that already exist
 * (by name) are left alone, so it is safe to run again.
 */

import { createInterface } from 'node:readline';
import { AGENTS } from './agents.mjs';

const RETELL_VOICES = ['11labs-Lily', '11labs-Dorothy', '11labs-Adrian'];
const VAPI_VOICE = 'EXAVITQu4vr4xnSDxMaL'; // Sarah

function askHidden(question) {
    if (!process.stdin.isTTY) throw new Error('Run this in a terminal, so the keys can be typed in.');
    return new Promise((resolve) => {
        const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
        process.stdout.write(`${question}\n`); // own line: readline clears the one being typed on
        rl._writeToOutput = () => {};
        rl.question('', (answer) => {
            rl.close();
            process.stdout.write('\n');
            resolve(answer.trim());
        });
    });
}

async function api(base, key, path, body) {
    const response = await fetch(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${path.split('?')[0]} failed (${response.status}): ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
}

async function setUpRetell(key, agents) {
    const call = (path, body) => api('https://api.retellai.com', key, path, body);
    const list = await call('/v2/list-agents?limit=1000', {});
    const existing = new Set((list.items ?? list).map((a) => a.agent_name));
    const voices = new Set((await call('/list-voices')).map((v) => v.voice_id));
    const voice = RETELL_VOICES.find((v) => voices.has(v)) ?? [...voices][0];

    for (const agent of agents) {
        if (existing.has(agent.name)) {
            console.log(`  already there: ${agent.name}`);
            continue;
        }
        const llm = await call('/create-retell-llm', {
            model: 'tell-1',
            general_prompt: agent.prompt,
            begin_message: agent.greeting,
            start_speaker: 'agent',
        });
        const created = await call('/create-agent', {
            agent_name: agent.name,
            voice_id: voice,
            language: 'en-US',
            response_engine: { type: 'retell-llm', llm_id: llm.llm_id },
        });
        await call(`/publish-agent-version/${created.agent_id}`, { version: created.version ?? 0 });
        console.log(`  created: ${agent.name}`);
    }
}

async function setUpVapi(key, agents) {
    const call = (path, body) => api('https://api.vapi.ai', key, path, body);
    const existing = new Set((await call('/assistant?limit=1000')).map((a) => a.name));
    for (const agent of agents) {
        if (existing.has(agent.name)) {
            console.log(`  already there: ${agent.name}`);
            continue;
        }
        await call('/assistant', {
            name: agent.name,
            firstMessage: agent.greeting,
            voice: { provider: '11labs', voiceId: VAPI_VOICE },
            model: { provider: 'openai', model: 'gpt-6-luna', messages: [{ role: 'system', content: agent.prompt }] },
        });
        console.log(`  created: ${agent.name}`);
    }
}

const retellKey = await askHidden('Demo Retell API key (hidden, Enter to skip): ');
const vapiKey = await askHidden('Demo Vapi private API key (hidden, Enter to skip): ');
try {
    if (retellKey) {
        console.log('Retell');
        await setUpRetell(retellKey, AGENTS.filter((a) => a.provider === 'retell'));
    }
    if (vapiKey) {
        console.log('Vapi');
        await setUpVapi(vapiKey, AGENTS.filter((a) => a.provider === 'vapi'));
    }
    console.log('Done. Add the same keys in the demo agency\'s Settings, then press Sync on its Agents page.');
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
