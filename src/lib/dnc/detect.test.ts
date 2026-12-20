import { describe, it, expect } from 'vitest';
import { detectOptOut } from './detect';

const user = (text: string) => `Agent: Hi, is this Sam?\nUser: ${text}`;

describe('detectOptOut: explicit requests', () => {
    it.each([
        'Stop calling me.',
        'please stop calling',
        "Don't call me again",
        'Do not call me anymore.',
        "Don't call this number again.",
        "don't ever call here",
        "I'm not interested, please stop calling me",
        'Take me off your call list',
        'Take my number off the list please',
        'Remove me from your list.',
        'Remove my number from your calling list',
        'Put me on your do not call list',
        'put me on the do-not-call list',
        'Add us to the DNC list',
        "stop calling me about this",
    ])('matches: %s', (text) => {
        const r = detectOptOut(user(text));
        expect(r.matched).toBe(true);
    });

    it('returns the phrase that matched', () => {
        const r = detectOptOut(user('Honestly, stop calling me.'));
        expect(r).toEqual({ matched: true, phrase: 'stop calling me' });
    });

    it('handles curly apostrophes and case', () => {
        expect(detectOptOut(user('DON\u2019T CALL ME again')).matched).toBe(true);
        expect(detectOptOut(user('Don\u2019t call me.')).matched).toBe(true);
    });
});

describe('detectOptOut: provider transcript formats', () => {
    it('Retell plain string with multi-line turns', () => {
        const t = 'Agent: Hello, this is Alex\nfrom Acme.\nUser: Um, I really need you to\nstop calling me\nAgent: Understood.';
        expect(detectOptOut(t).matched).toBe(true);
    });

    it('Vapi labels the bot "AI"', () => {
        expect(detectOptOut('AI: Hello?\nUser: Do not call me again.').matched).toBe(true);
        expect(detectOptOut("AI: Don't call me again, says the script\nUser: ok").matched).toBe(false);
    });

    it('Bland concatenated transcript (assistant / user / agent-action)', () => {
        const t = "assistant: Hi there\nuser: take me off your list\nagent-action: Don't call me again";
        expect(detectOptOut(t).matched).toBe(true);
        expect(detectOptOut("assistant: I will stop calling you\nagent-action: stop calling me\nuser: ok").matched).toBe(false);
    });

    it('ElevenLabs "User:" labels', () => {
        expect(detectOptOut('Agent: Hi\nUser: Please stop calling.').matched).toBe(true);
    });

    it('other labels for the other person count too', () => {
        expect(detectOptOut('Agent: Hi\nCustomer: stop calling me').matched).toBe(true);
        expect(detectOptOut('Bot: Hi\nCaller: stop calling me').matched).toBe(true);
    });

    it('ignores the agent, however it phrases it', () => {
        const t = "Agent: If you say stop calling me, I'll take you off your list. Don't call me again is not something I can do.\nUser: Sure, tell me more.";
        expect(detectOptOut(t).matched).toBe(false);
    });

    it('returns no match when the transcript has no speaker labels', () => {
        expect(detectOptOut('stop calling me').matched).toBe(false);
        expect(detectOptOut("Hello this is the script. Don't call me again, remove me from your list").matched).toBe(false);
    });

    it('returns no match for empty input', () => {
        expect(detectOptOut('').matched).toBe(false);
        expect(detectOptOut(undefined).matched).toBe(false);
        expect(detectOptOut(null).matched).toBe(false);
    });
});

describe('detectOptOut: things that are not opt-outs', () => {
    it.each([
        "Don't call me before 5",
        "don't call me Robert, call me Bob",
        "Don't call me on my cell, use the office line",
        'Why did you stop calling?',
        "I didn't say stop calling",
        "Please don't call me after 8pm",
        'Do not call me on weekends',
        "Don't call me at work",
        "You never stop calling me, don't call me back",
        "If you stop calling me I'll be happy to chat later",
        "Don't stop calling me",
        'Take me off the email list',
        'Remove me from your mailing list',
        "You don't call me anymore",
        'Can you call me back tomorrow?',
    ])('does not match: %s', (text) => {
        expect(detectOptOut(user(text)).matched).toBe(false);
    });
});

const should = [
    'Remove my number from your system',
    'Quit calling me',
    'Never call me again',
    'Lose my number',
    'I told you not to call me',
    "Please don't contact me again",
    'You need to stop calling me before I report you',
    'I want to be taken off your list',
    'Unsubscribe me',
    'Can you please stop calling me?',
    'Could you stop calling me',
    "I'm asking you to stop calling me",
    'I told you to stop calling me',
    'I want you to stop calling me',
    'You people need to stop calling me',
    'Hey, just stop calling me already',
    'I said stop calling me',
    "Seriously, don't call me anymore",
    'No. Do not call me again.',
    'You can stop calling me now',
    'Delete my number from your database',
    'Take us off your calling list',
    'Remove me from the do not call list',
    "Don't call me. Never again.",
    "I'm not interested, quit calling me",
    'Unsubscribe me please',
    "Don't ever contact me again",
    "Please don't call me, I'm not interested",
];
const shouldNot = [
    'I need debt collectors to stop calling me',
    'Can you make these robocallers stop calling me',
    'I want my landlord to stop calling me',
    'The collection agency needs to stop calling me',
    'Does your service get spammers to stop calling me',
    "Can you take me off the list for Tuesday's appointment",
    "Please don't call me, I'll call you",
    "Don't call me, text me",
    "Don't call me. Text me instead.",
    "my mom said don't call me",
    'They told me to stop calling',
    'They told me to stop calling you',
    'Stop calling me sir',
    "You can stop calling me ma'am",
    "Don't call me back tonight",
    'My bank keeps calling, can you get them to stop calling me',
    'I want them to stop calling me',
    'She needs to stop calling me',
    "I'd like you to take me off the list for the webinar",
    "Don't call me Mr. Smith",
    "Please don't call me before noon",
    "Don't call me after dinner",
    "Don't call me at the office, call my cell",
    'Quit calling me names',
    'You never call me again after the first visit',
    'Remove me from the email list',
    'Unsubscribe from your newsletter',
    "Don't call me on Fridays",
    'I will never call you again',
    "I'd never call you again",
    'Please text me instead of calling',
    'Stop calling my sister',
];

describe('detectOptOut: rule-based table', () => {
    it.each(should)('matches: %s', (t) => expect(detectOptOut(user(t)).matched).toBe(true));
    it.each(shouldNot)('does not match: %s', (t) => expect(detectOptOut(user(t)).matched).toBe(false));
});

describe('detectOptOut: multi-turn and agent scripts', () => {
    it('finds the request in a later turn of a long call', () => {
        const t = 'Agent: Hi, is this Sam?\nUser: Who is this?\nAgent: Alex from Acme.\nUser: Not interested.\nAgent: Can I ask why?\nUser: Just stop calling me.\nAgent: Of course.';
        expect(detectOptOut(t).matched).toBe(true);
    });
    it('does not combine a limit in one turn with a request in another', () => {
        const t = "Agent: When is good?\nUser: Don't call me before 5.\nAgent: Okay.\nUser: Thanks, bye.";
        expect(detectOptOut(t).matched).toBe(false);
    });
    it('ignores the agent reading its own opt-out script', () => {
        const t = "Agent: If you'd like me to stop calling you, just say stop calling me, and I will take you off our list.\nAgent: Don't call me again is something you can say anytime.\nUser: Okay, what is this about?";
        expect(detectOptOut(t).matched).toBe(false);
    });
    it('a quoted opt-out by the other person about someone else does not match', () => {
        expect(detectOptOut('Agent: Hi\nUser: My husband told me to say remove me from your list, but I wanted to hear the offer.').matched).toBe(false);
    });
});

describe('detectOptOut: round 3 phrasing', () => {
    it.each([
        'I told you to take me off your list',
        'I asked you guys to remove me from your list last week',
        "I'd like you to stop calling me",
        'I would like you to stop calling me',
        "I don't want you to call me anymore",
        "I don't want you calling me",
        "I don't want any more calls from you",
        'No more calls',
        'Stop fucking calling me',
        "Don't fucking call me",
        'Quit freaking calling me',
        'Yeah um please don\'t call me again',
        'Yep, hello, you know, stop calling me',
        'I want to be on the do not call list',
        'Put me on your do not call list',
        'Please add me to the do not call list',
        'I want to be added to your do not call list',
    ])('matches: %s', (t) => expect(detectOptOut(user(t)).matched).toBe(true));

    it.each([
        'He told the bank to stop calling',
        'How do I get telemarketers to take me off their list',
        'Is there a do not call list I can join for telemarketers',
        "I'm suing them because they refused to remove me from their list",
        "The doctor said don't call again until the results are in",
        "I don't want you to call me before noon",
        "I don't want you to call me at work",
        "I don't want any more calls from my ex",
        "I don't want you to call me, I want you to text me",
        'You never call me back',
        'Can you stop calling me Mister Smith',
        'My boss told me to stop calling in sick',
        'He told you to take me off your list',
        'My husband told me to say take me off your list',
        'No more calls from the bank',
        "I don't want you to call me on weekends",
    ])('does not match: %s', (t) => expect(detectOptOut(user(t)).matched).toBe(false));
});

describe('detectOptOut: round 4 phrasing', () => {
    it.each([
        "No, I'm not interested and please don't call me again",
        "I'm not interested and stop calling me",
        'Remove this number from your list',
        'Take this number off your list',
        'Take that phone number off the call list',
        "I'm gonna need you to stop calling me",
        "I'm going to need you to stop calling me",
        'I would like to be on the do not call list',
        'I need to be put on your do not call list',
    ])('matches: %s', (t) => expect(detectOptOut(user(t)).matched).toBe(true));

    it.each([
        "I don't want any more calls about the old address, use the new one",
        'I do not want any more calls regarding my account balance',
        'Do I have to be on the do not call list to file a complaint',
        'How do I put myself on the do not call list',
        "He said he's busy and don't call me again",
        'My wife is sick and the bank needs to stop calling me',
        "They said they'd stop and don't call me again",
        'The bank said stop calling and I agree',
    ])('does not match: %s', (t) => expect(detectOptOut(user(t)).matched).toBe(false));
});

describe('detectOptOut: " and " split allowlist', () => {
    it.each([
        'I already said no and I want you to stop calling me',
        "No, I'm not interested and please don't call me again",
        'You have the wrong number and please stop calling me',
        "I'm done and stop calling me",
        "I don't need it and don't call me again",
    ])('matches: %s', (t) => expect(detectOptOut(user(t)).matched).toBe(true));

    it.each([
        'Get the bank to leave me alone and stop calling me',
        'I want them to apologize and stop calling me',
        'Can you tell the debt people to go away and stop calling me',
        "You can call me after six and don't call me before that",
        'Tell my ex to grow up and stop calling me',
        "He said he's busy and don't call me again",
        'My wife is sick and the bank needs to stop calling me',
        "I'm at the store and don't call me again",
    ])('does not match: %s', (t) => expect(detectOptOut(user(t)).matched).toBe(false));
});
