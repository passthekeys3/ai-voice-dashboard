/**
 * Detect an explicit "do not call me" request in a call transcript.
 *
 * Deliberately conservative: it only matches plain requests ("stop calling me",
 * "don't call me again", "take me off your list"), only in lines spoken by the other
 * person (never the agent, whose own script could contain these words), and it ignores
 * sentences that limit WHEN or HOW to call ("don't call me before 5", "don't call me on
 * my cell"). A miss costs one more call the person can refuse again; a false match
 * silently blocks a real lead, so doubtful cases are not matched.
 *
 * Transcript formats this reads (see src/lib/webhooks/adapters):
 *   Retell      plain string "Agent: ...\nUser: ..." (a turn may span several lines)
 *   Vapi        "Agent: ..." / "User: ..." built per final utterance; the end-of-call
 *               report carries Vapi's own string, which labels the bot "AI:"
 *   Bland       "Agent: ..." / "User: ..."; concatenated_transcript uses "assistant:" /
 *               "user:" and "agent-action:" lines
 *   ElevenLabs  "Agent: ..." / "User: ..."
 * A transcript with no speaker labels at all returns no match.
 */

export type OptOutDetection = { matched: true; phrase: string } | { matched: false };

const AGENT_LABELS = new Set(['agent', 'agent-action', 'ai', 'assistant', 'bot', 'system']);

const LABEL_RE = new RegExp(
    '^\\s*(?:\\[?\\d{1,2}:\\d{2}(?::\\d{2})?\\]?\\s*)?\\[?\\s*' +
    '(agent[-_ ]action|agent|ai|assistant|bot|system|user|customer|caller|human|contact|lead|client|prospect|patient|callee|recipient)' +
    '(?:\\s*\\([^)]{0,40}\\))?\\s*\\]?\\s*:\\s?',
    'i',
);

/** The other person's lines, one string per turn, in order. */
function otherPartyTurns(transcript: string): string[] {
    const turns: { agent: boolean; text: string }[] = [];
    let current: { agent: boolean; text: string } | null = null;
    for (const line of transcript.split(/\r?\n/)) {
        const m = LABEL_RE.exec(line);
        if (m) {
            const label = m[1].toLowerCase().replace(/[_ ]/g, '-');
            current = { agent: AGENT_LABELS.has(label), text: line.slice(m[0].length) };
            turns.push(current);
        } else if (current && line.trim()) {
            // Continuation of a multi-line turn
            current.text += ' ' + line.trim();
        }
    }
    return turns.filter((t) => !t.agent).map((t) => t.text);
}

function normalize(text: string): string {
    return text
        .replace(/[\u2018\u2019\u02BC\u0060\u00B4]/g, "'")
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

const OBJECT = "(me|us|here|this number|this phone|my number|our number|my phone|my cell|my house|my home|my line)";
const YOU_PLAIN = "(?:you(?:\\s+(?:guys|people|all))?|y'?all)";
const CALL_OBJ = "(?:me|us|here|this number|this phone|my number|our number|my phone)";
const INTENS = "(?:(?:fucking|fuckin'?|fricking|freaking|friggin'?|effing|f[\\W*]{1,4}ing|damn|damned|goddamn|goddamned|bloody|flipping|dang|ever|just|really)\\s+)*";
const STOP_RE = new RegExp(`\\b(?:stop|quit)\\s+${INTENS}(?:calling|phoning|ringing|dialing|dialling)(?:\\s+${OBJECT}\\b)?`);
const DONT_RE = new RegExp(`\\b(?:don'?t|do not)\\s+${INTENS}(?:call|contact|phone)\\s+${CALL_OBJ}\\b`);
const DONT_WANT_RE = new RegExp(
    `\\b(?:i|we)\\s+(?:really\\s+)?(?:do not|don'?t)\\s+want\\s+${YOU_PLAIN}\\s+(?:to\\s+${INTENS}(?:call|contact|phone)|(?:calling|contacting|phoning))\\s+${CALL_OBJ}\\b`,
);
const NO_MORE_CALLS_RE = new RegExp(
    `\\b(?:(?:i|we)\\s+(?:do not|don'?t)\\s+want\\s+any\\s+more|no more)\\s+(?:phone\\s+)?calls?\\b(?:\\s+from\\s+(?:you(?:\\s+(?:guys|people))?|y'?all|this\\s+(?:company|number))\\b)?`,
);
const NEVER_RE = new RegExp(`\\bnever\\s+(?:ever\\s+)?(?:call|contact|phone)\\s+${CALL_OBJ}\\s+again\\b`);
const TOLD_RE = new RegExp(`\\b(?:i|we)\\s+(?:already\\s+|clearly\\s+)?(?:told|asked|said to)\\s+you\\s+(?:not to|to not|never to)\\s+(?:call|contact|phone)\\s+${CALL_OBJ}\\b`);
const LIST_WORDS = "(?:(?:call|calling|calls|phone|contact|contacts|dialing|dialling|marketing|customer|do[ -]?not[ -]?call|dnc)\\s+)?(?:list|lists|database|system|systems|records|files)";
const WHO = "(?:me|us|(?:my|our|this|that) (?:phone )?number|my name|our name)";
const OFF_LIST_RE = new RegExp(
    `\\b(?:(?:take|remove|delete)\\s+${WHO}|taken|removed|deleted)\\s+(?:off|from|out of)(?:\\s+of)?\\s+(?:your|the|that|this)\\s+${LIST_WORDS}\\b`,
);
const ON_DNC_RE = new RegExp(
    `\\b(?:(?:put|add|place|list)\\s+${WHO}\\s+(?:on|onto|to|in)|(?:be|being|been)\\s+(?:(?:put|placed|added|listed)\\s+)?(?:on|onto|to|in)|(?:put|placed|added|listed)\\s+(?:on|onto|to|in))\\s+(?:your|the|that|a|my)\\s+(?:internal\\s+)?(?:do[ -]?not[ -]?call|dnc|don'?t[ -]call)\\b`,
);
const LOSE_RE = /\b(?:lose|delete|erase|forget|remove)\s+(?:my|our)\s+(?:phone\s+)?(?:number|info|information|details)\b/;
const UNSUBSCRIBE_RE = /\bunsubscribe\s+(?:me|us)\b/;

/** What may follow the request without turning it into a conditional or a correction. */
const TAIL_OK = /^(?:$|again\b|anymore\b|any more\b|any longer\b|ever\b|anytime\b|any time\b|at all\b|please\b|thanks\b|thank\b|ok\b|okay\b|now\b|right now\b|already\b|immediately\b|about\b|regarding\b|with\b|because\b|before\b)/;

/** A time-bound clause is a preference, not an opt-out. "before I report you" is a threat, not a time. */
const TIME_WORD = "(?:\\d|noon|midnight|morning|afternoon|evening|night|weekend|week|lunch|dinner|breakfast|work|school|bed|church|holiday|christmas|tomorrow|today|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\b)";
const TIME_RE = new RegExp(
    `\\b(?:(?:before|after|until|till|between|during|around)\\s+(?:the\\s+|my\\s+|about\\s+|like\\s+)?${TIME_WORD}|` +
    "(?:before|after|until|till)\\s+i(?:'m| am| get| got| wake| finish| leave| have| come)\\b|" +
    "unless|except|only|early|earlier|late|later|" +
    'weekends?|weekdays?|mornings?|afternoons?|evenings?|nights?|tonight|tomorrow|' +
    'next (?:week|month)|this (?:week|weekend|morning|afternoon|evening)|' +
    '(?:mon|tues|wednes|thurs|fri|satur|sun)days?|' +
    "\\d{1,2}(?::\\d{2})?\\s*(?:am|pm|a\\.m\\.?|p\\.m\\.?|o'clock)|at \\d|" +
    'at (?:work|home|the office|my work|my office|my home|night|dinner|lunch)|' +
    "while i'?m|when i'?m|dinner|lunch)\\b",
);

/** A channel or callback preference, judged on the whole sentence (and a continuing next one). */
const CHANNEL_RE = new RegExp(
    "\\b(?:i(?:'ll| will| can| could)\\s+(?:call|ring|phone|reach out|get back|text|email|contact)\\b|" +
    '(?:text|email|e-mail|message|dm)\\s+(?:me|us)\\b|' +
    'instead|use\\s+(?:the|my|our)\\b|call\\s+(?:the|my|our)\\s+(?:office|work|cell|home|other)|via|by\\s+(?:phone|text|email)|' +
    'on my (?:cell|mobile|work|home|office|landline|business|personal)|' +
    'on (?:the |this )?(?:cell|mobile|landline|work|office|home) (?:phone|line|number))\\b',
);
const PERMANENT_RE = /\b(?:again|anymore|any more|ever|any longer|at all)\b/;
const CONTINUES_RE = /^(?:text|email|e-mail|message|call|use|reach|try|send|instead|i'?ll|i will|just|you can|please (?:text|email|use))\b/;

const WH_OR_CONDITIONAL = /\b(?:why|how|how come|when|what|if|unless|whether)\b/;
const DENIED_SAYING = /(?:n'?t|not|never)\s+(?:say|said|saying|ask|asked|asking|tell|told|telling|mean|meant|want you to)\b/;
const NEGATED_VERB = /\b(?:don'?t|do not|never|won'?t|wouldn'?t|can'?t|cannot|shouldn'?t)\s+(?:ever\s+|even\s+|you\s+)?$/;

// Imperative prefix: only fillers, or words addressed to the agent ("you need to", "can you",
// "I want you to"). A different subject or object in between ("make X stop", "X needs to
// stop", "my mom said") is a third party, not a request to us.
const YOU = "(?:you(?:\\s+(?:guys|people|all))?|y'?all)";
const FILLER = "(?:yeah|yea|yep|yup|nah|nope|hi|hello|like|i mean|you know|please|just|ok|okay|so|hey|and|now|well|look|listen|yes|no|oh|um|uh|then|really|seriously|honestly|alright|right|but|sir|ma'?am|man|dude|buddy|come on|i said(?: to)?|i'?m saying)\\b";
const ADDRESSED =
    `(?:${YOU}\\s+(?:(?:really|just|gotta|better|need to|have to|has to|must|should|ought to|can|could|will|would|got to)(?:\\s+|$))+|` +
    `(?:can|could|would|will)\\s+${YOU}\\b|` +
    `(?:(?:i|we)(?:'m|\\s+am)\\s+(?:gonna|going to|about to)\\s+(?:need|have to|want)\\s+${YOU}(?:\\s+to)?\\b|(?:i'?d|i\\s+would|we'?d|we\\s+would)\\s+(?:really\\s+|just\\s+)?(?:like|love|appreciate)\\s+${YOU}(?:\\s+to)?\\b|(?:i|we)(?:'m|\\s+am)?\\s+(?:really\\s+|just\\s+|absolutely\\s+|already\\s+)?(?:want|wanted|need|needed|told|asked|ask|tell|telling|asking|demand|expect)\\s+${YOU}(?:\\s+to)?\\b))`;
const IMPERATIVE_PREFIX_RE = new RegExp(`^(?:(?:${FILLER}|${ADDRESSED})\\s*)*$`);

/** Someone else's request being relayed ("my husband told me to say ..."). */
const REPORTED_RE = /\b(?:said|says|saying|told|tells|asked|asks|wants|they|he|she|my (?:mom|mother|dad|father|husband|wife|boss|son|daughter|friend|neighbor))\b/;

const FIRST_PERSON_TO_YOU_RE = /\b(?:i|we)\s+(?:already\s+|clearly\s+|also\s+)?(?:told|asked|said to)\s+you(?:\s+(?:guys|people|all))?\s+to\b/g;

const WANTS_RE = /\b(?:want|wanna|wanted|like|love|need|wish|asked|ask|asking|request|requesting)\b/;

/**
 * What may sit before " and " when the request after it is judged on its own: a first-person
 * refusal or farewell to the agent. Anything else (a story about someone else, a different
 * request) means the whole clause is judged as one and fails the prefix rule.
 */
const REFUSAL_RE = new RegExp(
    "^(?:" +
    "(?:i'?m|i am|we'?re|we are)\\s+(?:really\\s+|just\\s+|totally\\s+)?(?:not|no longer)\\s+interested(?:\\s+(?:thanks|thank you))?|" +
    "(?:not|no longer)\\s+interested|" +
    "(?:i'?m|i am|we'?re|we are)\\s+(?:all\\s+)?good|" +
    "(?:i|we)\\s+(?:already\\s+)?(?:said|told you)\\s+no|" +
    "(?:i|we)\\s+(?:do not|don'?t)\\s+(?:want|need)\\s+(?:it|this|that|anything)|" +
    "(?:(?:you|i|we)\\s+)?(?:have|'ve got|got)\\s+(?:the|a)\\s+wrong\\s+number|" +
    "(?:this is|that is|it is|it'?s)\\s+(?:the|a)\\s+wrong\\s+number|" +
    "(?:i'?m|we'?re)\\s+done|no thanks|no thank you|goodbye|bye" +
    ")$",
);

function isRefusal(left: string): boolean {
    let text = left.replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (REFUSAL_RE.test(text)) return true;
    const filler = new RegExp(`^${FILLER}\\s*`);
    while (filler.test(text)) text = text.replace(filler, '');
    return text === '' || REFUSAL_RE.test(text);
}

function prefixAllows(prefix: string, imperative: boolean): boolean {
    if (WH_OR_CONDITIONAL.test(prefix)) return false;
    if (DENIED_SAYING.test(prefix)) return false;
    if (NEGATED_VERB.test(prefix)) return false;
    // First person speaking to the agent ("I told you to ...") is our own caller; anyone else is relayed speech
    const ownRequest = prefix.replace(FIRST_PERSON_TO_YOU_RE, ' ');
    if (!imperative && REPORTED_RE.test(ownRequest)) return false;
    if (imperative && !IMPERATIVE_PREFIX_RE.test(prefix.replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim())) return false;
    return true;
}

interface Candidate { re: RegExp; imperative: boolean; hasTail: boolean; strictTail?: boolean }
const CANDIDATES: Candidate[] = [
    { re: STOP_RE, imperative: true, hasTail: true },
    { re: DONT_RE, imperative: true, hasTail: true },
    { re: NEVER_RE, imperative: true, hasTail: true },
    { re: DONT_WANT_RE, imperative: true, hasTail: true },
    { re: NO_MORE_CALLS_RE, imperative: true, hasTail: true, strictTail: true },
    { re: TOLD_RE, imperative: false, hasTail: true },
    { re: OFF_LIST_RE, imperative: false, hasTail: false },
    { re: ON_DNC_RE, imperative: false, hasTail: false },
    { re: LOSE_RE, imperative: true, hasTail: true },
    { re: UNSUBSCRIBE_RE, imperative: true, hasTail: true },
];

function matchClause(clause: string, sentence: string, nextSentence: string): string | null {
    if (!clause) return null;
    for (const { re, imperative, hasTail, strictTail } of CANDIDATES) {
        const m = re.exec(clause);
        if (!m) continue;
        if (!prefixAllows(clause.slice(0, m.index), imperative)) continue;
        const tail = clause.slice(m.index + m[0].length).replace(/^[\s\-\u2013\u2014]+/, '');
        if (re === ON_DNC_RE && /^(?:be|being|been)\b/.test(m[0]) && !WANTS_RE.test(clause.slice(0, m.index))) {
            // a question about the list ("do I have to be on it?") is not a request to join it
            continue;
        }
        if (re === OFF_LIST_RE) {
            // "take me off the list for Tuesday's appointment" is not about calls
            if (/^for\b/.test(tail) && !/\b(?:your|call|calls|calling|phone|contact|contacts|dialing|dialling|marketing)\b/.test(m[0])) continue;
        }
        if (hasTail) {
            // "more calls about <topic>" is not a general opt-out
            if (!TAIL_OK.test(tail) || (strictTail && /^(?:about|regarding|with)\b/.test(tail))) continue;
            if (TIME_RE.test(clause)) continue;
            const context = CONTINUES_RE.test(nextSentence) ? `${sentence} ${nextSentence}` : sentence;
            if (CHANNEL_RE.test(context) && !PERMANENT_RE.test(sentence)) continue;
        }
        return m[0].slice(0, 120);
    }
    return null;
}

export function detectOptOut(transcript: string | null | undefined): OptOutDetection {
    if (!transcript || typeof transcript !== 'string') return { matched: false };

    for (const turn of otherPartyTurns(transcript)) {
        const text = normalize(turn);
        if (!text) continue;
        // Sentences first, then clauses, so "don't call me Robert, call me Bob" is judged
        // clause by clause and a leading "I'm not interested," does not poison the request.
        const sentences = text.split(/[.!?;]+/).map((x) => x.trim());
        for (let i = 0; i < sentences.length; i++) {
            const sentence = sentences[i];
            const next = sentences[i + 1] ?? '';
            for (const clause of sentence.split(/,|\bbut\b/)) {
                const trimmed = clause.trim();
                let phrase = matchClause(trimmed, sentence, next);
                // "I'm not interested and please don't call me again": judge the part after "and"
                // on its own, only when everything before it is a first-person refusal or farewell (REFUSAL_RE).
                if (!phrase && / and /.test(trimmed)) {
                    const parts = trimmed.split(/ and /);
                    for (let k = 1; k < parts.length && !phrase; k++) {
                        if (!parts.slice(0, k).every(isRefusal)) continue;
                        phrase = matchClause(parts.slice(k).join(' and '), sentence, next);
                    }
                }
                if (phrase) return { matched: true, phrase };
            }
        }
    }
    return { matched: false };
}
