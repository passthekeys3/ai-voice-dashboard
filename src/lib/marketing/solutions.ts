/**
 * Content for the industry solution pages (/solutions/[slug]).
 *
 * Only describe what the product does today: post-call workflows (CRM updates,
 * GoHighLevel/Google Calendar booking, email, webhooks), CRM-triggered and scheduled outbound calls with calling
 * windows, knowledge bases, booking during calls (Growth and up), transfers to a person (Retell and Vapi),
 * transcripts and analytics.
 * No invented results or statistics.
 */
import { Phone, TrendingUp, Users, Headphones, Wrench, Scale, Car, type LucideIcon } from 'lucide-react';
import type { SolutionSlug } from './solution-links';

export interface Solution {
    slug: SolutionSlug;
    /** Short industry name, e.g. "Dental practices" */
    name: string;
    title: string;
    headline: string;
    description: string;
    metaDescription: string;
    icon: LucideIcon;
    /** Why calls go wrong today, in the reader's terms */
    problem: string;
    benefits: { title: string; description: string }[];
    callFlow: { title: string; description: string }[];
    /** Illustrative only; rendered with an "example" label */
    sampleConversation: { speaker: 'agent' | 'caller'; text: string }[];
    useCases: string[];
    setup: string[];
    /** Honest limits and caveats */
    goodToKnow: string[];
    faqs: { question: string; answer: string }[];
    examplePrompt: string;
}

export const SOLUTIONS: Record<SolutionSlug, Solution> = {
    dental: {
        slug: 'dental',
        name: 'Dental practices',
        title: 'AI Voice Agents for Dental Practices',
        headline: 'Answer every patient call, even after hours',
        description: 'An AI receptionist that answers questions about your practice, takes new-patient and appointment requests, and hands your front desk a clean summary of every call.',
        metaDescription: 'AI voice agents for dental practices: answer patient calls 24/7, capture appointment requests, and transfer emergencies to on-call staff.',
        icon: Phone,
        problem: 'The phone rings while your front desk is checking someone in, during lunch, and after you close. Callers who reach voicemail often call the next practice on the list. An AI receptionist picks up every call, answers the routine questions, and makes sure nothing waits until the morning without a record.',
        benefits: [
            { title: 'Every call answered', description: 'The agent picks up during busy hours, lunch, evenings and weekends, so patients never land in voicemail.' },
            { title: 'Answers from your own information', description: 'Upload your hours, services, accepted insurance carriers, location and policies. The agent answers from that knowledge base instead of guessing.' },
            { title: 'Appointment requests captured', description: 'The agent collects the caller’s name, number and what they need. A workflow then books the next open slot in GoHighLevel or Google Calendar, or alerts your team to call back.' },
            { title: 'Emergencies go to a person', description: 'Tell the agent what counts as urgent. Those calls transfer straight to your on-call number.' },
            { title: 'Recall and reminder calls', description: 'Schedule outbound calls for cleanings and follow-ups. Calls only go out inside the calling hours you set, in the patient’s time zone.' },
            { title: 'A summary for your front desk', description: 'Every call is logged with a transcript and summary, and can be emailed to you or update the contact in your CRM.' },
        ],
        callFlow: [
            { title: 'Patient calls', description: 'The call rings through to your AI receptionist on your existing or new number, 24/7.' },
            { title: 'Agent handles the conversation', description: 'It answers questions from your knowledge base, takes the appointment request, and transfers anything urgent.' },
            { title: 'Workflows run after the call', description: 'The contact is created or updated, the appointment is booked, and your team is notified.' },
            { title: 'Your team reviews', description: 'Transcripts, recordings and summaries are in the dashboard so nothing gets lost between shifts.' },
        ],
        sampleConversation: [
            { speaker: 'agent', text: 'Thanks for calling Bright Smile Dental, this is Ava. How can I help?' },
            { speaker: 'caller', text: 'Hi, I’m new to the area and looking for a cleaning. Do you take Delta Dental?' },
            { speaker: 'agent', text: 'We do accept Delta Dental. I can get you set up as a new patient. Can I have your full name and the best number to reach you?' },
            { speaker: 'caller', text: 'Jordan Lee, 555-0142. Mornings work best.' },
            { speaker: 'agent', text: 'Got it, Jordan. I’ve noted mornings, and our team will call you first thing tomorrow to confirm a time.' },
        ],
        useCases: ['After-hours calls', 'New-patient requests', 'Appointment requests', 'Office hours and directions', 'Insurance questions', 'Recall reminders', 'Emergency routing'],
        setup: [
            'A phone number: buy one in the dashboard or use one you already have with your voice provider',
            'Your practice details for the knowledge base: hours, services, insurance carriers, location, policies',
            'The calendar or CRM you book into (GoHighLevel or Google Calendar)',
            'An on-call number for urgent transfers',
        ],
        goodToKnow: [
            'BuildVoiceAI is not HIPAA compliant yet and does not sign BAAs. Talk to your compliance advisor before using it for calls that involve patient health information.',
            'Send emergencies to a number someone always answers. If a transfer isn’t picked up, some phone carriers end the call, so test it before you rely on it.',
            'There is no direct integration with practice-management software such as Dentrix or Open Dental. Bookings go to GoHighLevel or Google Calendar.',
            'The agent can say which insurance carriers you accept, but it does not check a patient’s eligibility or coverage.',
        ],
        faqs: [
            { question: 'Can the AI book directly into my schedule?', answer: 'Yes, if you book in GoHighLevel or Google Calendar. With live booking, the agent checks open times and books while the patient is on the phone. Or a workflow can book the next open slot after the call. It does not write to practice-management systems like Dentrix or Open Dental.' },
            { question: 'What happens with dental emergencies?', answer: 'You define what counts as urgent in the agent’s instructions. Those calls are transferred to the number you choose, such as your on-call dentist.' },
            { question: 'Will patients know they are talking to an AI?', answer: 'You control the greeting. Many practices have the agent introduce itself as a virtual receptionist so callers know what to expect.' },
            { question: 'Is it HIPAA compliant?', answer: 'Not yet, and we do not sign BAAs. Data is encrypted at rest and in transit, but check with your compliance advisor before handling patient health information.' },
        ],
        examplePrompt: 'A friendly dental receptionist that answers questions about our hours, services and accepted insurance, takes appointment requests with the caller’s name and number, and transfers emergencies to the on-call dentist.',
    },
    'real-estate': {
        slug: 'real-estate',
        name: 'Real estate',
        title: 'AI Voice Agents for Real Estate',
        headline: 'Qualify every lead while you’re out showing homes',
        description: 'An AI assistant that answers listing calls, qualifies buyers and sellers, schedules showings, and puts every lead in your CRM with notes and tags.',
        metaDescription: 'AI voice agents for real estate: answer listing calls instantly, qualify buyers, schedule showings, and update GoHighLevel after every call.',
        icon: TrendingUp,
        problem: 'Leads call when they see the sign or the listing, which is usually when you’re in a showing, at a closing or driving. Speed matters: the first agent to have a real conversation often wins the client. An AI assistant answers right away, asks the qualifying questions, and leaves you a lead that is ready for a callback.',
        benefits: [
            { title: 'Instant answer on every inquiry', description: 'Sign calls, listing calls and portal leads get a real conversation immediately instead of voicemail.' },
            { title: 'Buyer and seller qualification', description: 'The agent asks your questions: budget, timeline, pre-approval, areas, whether they’re working with an agent, and what they need to sell.' },
            { title: 'Listing details on hand', description: 'Load your listings, neighborhoods and FAQs into the knowledge base so the agent can answer price, size and feature questions.' },
            { title: 'Showings scheduled', description: 'A workflow books the next open showing slot in your GoHighLevel or Google calendar.' },
            { title: 'Leads organized in your CRM', description: 'Contacts are created or updated with call notes, tags and a lead score, and moved to the right pipeline stage.' },
            { title: 'Speed-to-lead calls', description: 'When a new lead lands in GoHighLevel, a trigger can start an outbound call within your calling hours.' },
        ],
        callFlow: [
            { title: 'Lead calls or comes in', description: 'Inbound calls ring to your AI assistant, and new CRM leads can trigger an outbound call.' },
            { title: 'Agent qualifies', description: 'It answers listing questions and works through your qualification questions naturally.' },
            { title: 'CRM updates itself', description: 'Contact, notes, tags, lead score and pipeline stage are written to GoHighLevel.' },
            { title: 'You follow up with context', description: 'Hot leads can trigger an email to you, and every transcript is in the dashboard before you call back.' },
        ],
        sampleConversation: [
            { speaker: 'agent', text: 'Hi, you’ve reached Maple Street Realty. I can help with questions about our listings. Which property are you calling about?' },
            { speaker: 'caller', text: 'The three-bedroom on Oak Avenue. Is it still available?' },
            { speaker: 'agent', text: 'It is. Are you already pre-approved, and when are you hoping to move?' },
            { speaker: 'caller', text: 'Pre-approved, and we’d like to be in by spring.' },
            { speaker: 'agent', text: 'Great. I’ll pass this to Sam, the listing agent, who will call you today to set up a showing.' },
        ],
        useCases: ['Sign and listing calls', 'Buyer qualification', 'Seller leads', 'Showing scheduling', 'Open house follow-up', 'Speed-to-lead calls', 'Past-client check-ins'],
        setup: [
            'A phone number for your listings or sign riders',
            'Your listings, neighborhoods and common questions for the knowledge base',
            'Your qualification questions and what makes a lead “hot”',
            'GoHighLevel (optional, for automatic CRM updates and lead triggers)',
        ],
        goodToKnow: [
            'Listing details come from the knowledge base you maintain. There is no direct MLS feed, so update it when listings change.',
            'Outbound calls must follow your local telemarketing rules (such as consent and do-not-call lists). Calling windows help, but compliance is your responsibility.',
        ],
        faqs: [
            { question: 'Can it call new leads automatically?', answer: 'Yes. A GoHighLevel trigger can start an outbound call when a new lead arrives, and calls only go out inside the calling hours you set for the lead’s time zone.' },
            { question: 'Does it connect to the MLS?', answer: 'Not directly. The agent answers from the listings and details you add to its knowledge base.' },
            { question: 'How do showings get booked?', answer: 'With live booking, the agent checks open times in GoHighLevel or Google Calendar and books during the call. Or a workflow can book the next open slot after the call, or email you to call the lead back.' },
            { question: 'Can each agent on my team have their own assistant?', answer: 'Yes. Plans include unlimited agents, so you can set one up per listing agent, team or market.' },
        ],
        examplePrompt: 'A professional real estate assistant that answers questions about our listings, qualifies buyers on budget, timeline and pre-approval, and books showings.',
    },
    'home-services': {
        slug: 'home-services',
        name: 'Home services',
        title: 'AI Voice Agents for Home Services',
        headline: 'Catch the call while you’re on the job',
        description: 'An AI receptionist for plumbers, electricians, HVAC and roofing companies. It answers every call, takes the job details, and sends real emergencies to whoever is on call.',
        metaDescription: 'AI voice agents for plumbing, HVAC, electrical and roofing: answer calls 24/7, collect job details, and transfer emergencies to your on-call tech.',
        icon: Wrench,
        problem: 'You can’t answer the phone from under a sink or on a roof, and someone with a leak won’t wait for a call back. They ring the next company. An AI receptionist picks up, finds out what’s wrong and where, and gets urgent jobs to your on-call tech while the rest wait for you in one place.',
        benefits: [
            { title: 'Answers while you work', description: 'Calls get picked up when you’re on a job, driving, at dinner or asleep.' },
            { title: 'The right details, every time', description: 'The agent asks for the address, the problem, how long it’s been going on and how to reach the caller, so you arrive knowing what to expect.' },
            { title: 'Emergencies go to a person', description: 'Say what counts as urgent, such as a burst pipe or no heat. Those calls transfer to your on-call number.' },
            { title: 'Visits on your calendar', description: 'After the call, a workflow can book the next open slot in GoHighLevel or Google Calendar.' },
            { title: 'Answers about your business', description: 'Add your service area, hours, trip fees and what you do and don’t fix. The agent answers from that instead of guessing.' },
            { title: 'Follow-up on estimates', description: 'Schedule a call to people who asked for an estimate, inside the calling hours you set.' },
        ],
        callFlow: [
            { title: 'Homeowner calls', description: 'The call goes to your AI receptionist, day or night.' },
            { title: 'Agent takes the job details', description: 'It asks what happened, where, and how urgent it is, and checks the caller is in your service area.' },
            { title: 'Urgent calls transfer', description: 'Emergencies ring your on-call tech. Everything else becomes a request or a booking.' },
            { title: 'You get the summary', description: 'An email or CRM update tells you who called and what they need before you call back.' },
        ],
        sampleConversation: [
            { speaker: 'agent', text: 'Thanks for calling Ridgeline Plumbing, this is Sam, the virtual assistant. What’s going on?' },
            { speaker: 'caller', text: 'My water heater is leaking all over the garage.' },
            { speaker: 'agent', text: 'Sorry to hear that. Were you able to shut off the water, and what’s the address?' },
            { speaker: 'caller', text: 'Yes, it’s off now. 48 Birch Lane.' },
            { speaker: 'agent', text: 'Good, that’s in our area. I’m connecting you with our on-call plumber now.' },
        ],
        useCases: ['After-hours calls', 'Emergency routing', 'Job details', 'Service area questions', 'Visit booking', 'Estimate follow-up', 'Seasonal tune-up reminders'],
        setup: [
            'A phone number: buy one in the dashboard or use one you already have with your voice provider',
            'Your service area, hours, services and any trip or call-out fees',
            'What counts as an emergency, and the on-call number to transfer to',
            'The calendar or CRM you book into (GoHighLevel or Google Calendar)',
        ],
        goodToKnow: [
            'Send emergencies to a number someone always answers. If a transfer isn’t picked up, some phone carriers end the call, so test it before you rely on it.',
            'There is no direct integration with field-service software such as ServiceTitan, Housecall Pro or Jobber. A webhook can send each call’s details to tools that accept them, often through Zapier or Make.',
            'The agent shouldn’t quote a price for a job it hasn’t seen. Give it your fixed fees, and have it offer a visit or a callback for the rest.',
            'Calls that are a danger to life, like a gas smell or an electrical fire, need the emergency services first. Put that in the agent’s instructions.',
        ],
        faqs: [
            { question: 'Can it tell an emergency from a routine job?', answer: 'You describe what counts as urgent in the agent’s instructions, such as flooding or no heat in winter. Those calls transfer to your on-call number, and the rest become requests.' },
            { question: 'Does it work with ServiceTitan, Housecall Pro or Jobber?', answer: 'Not directly. After each call a webhook can send the details to any tool that accepts webhooks, including automation tools like Zapier and Make.' },
            { question: 'Can it book the visit?', answer: 'Yes. With live booking, the agent checks open times in GoHighLevel or Google Calendar and books during the call. Or a workflow can book the next open slot afterwards, or email you so you confirm the time yourself.' },
            { question: 'What if a caller is outside my service area?', answer: 'Tell the agent which towns or zip codes you cover. It can let the caller know politely instead of taking a job you can’t do.' },
        ],
        examplePrompt: 'A friendly receptionist for a plumbing company that asks for the address and what’s wrong, checks the caller is in our service area, transfers leaks and flooding to the on-call plumber, and takes a message for everything else.',
    },
    legal: {
        slug: 'legal',
        name: 'Law firms',
        title: 'AI Voice Agents for Law Firms',
        headline: 'Answer new clients the first time they call',
        description: 'An AI intake assistant that answers every call, collects the basics of a matter, and gets the summary to your team, without giving legal advice.',
        metaDescription: 'AI voice agents for law firms: answer calls 24/7, collect intake details by practice area, and send summaries to your team. No legal advice given.',
        icon: Scale,
        problem: 'People often call a lawyer on one of the worst days of their life, and often outside office hours. If they reach voicemail, many keep dialing until someone answers. An AI intake assistant picks up, listens, asks the questions your intake form would, and has a summary waiting for you.',
        benefits: [
            { title: 'Every inquiry answered', description: 'Evenings, weekends and court days are covered, so a new client talks to someone on the first try.' },
            { title: 'Intake by practice area', description: 'Set up an agent per practice area, each with its own questions: what happened, when, where and who is involved.' },
            { title: 'Clear limits on what it says', description: 'Instruct the agent to say it’s a virtual assistant, to give no legal advice, and to make no promises about a case.' },
            { title: 'Urgent matters reach a person', description: 'Calls you define as urgent, such as an arrest or a hearing tomorrow, transfer to the number you choose.' },
            { title: 'Consultations on the calendar', description: 'After the call, a workflow can book the next open slot in GoHighLevel or Google Calendar, or email you to confirm a time.' },
            { title: 'A record of each call', description: 'Your team gets the transcript and summary before calling back, so the caller doesn’t have to start over.' },
        ],
        callFlow: [
            { title: 'Potential client calls', description: 'The AI intake assistant answers and says who, and what, it is.' },
            { title: 'Agent asks your questions', description: 'It collects contact details, the type of matter, key dates and the other parties’ names.' },
            { title: 'Urgent calls transfer', description: 'Anything on your urgent list rings through to your team.' },
            { title: 'Your team decides', description: 'You read the summary, check for conflicts and choose whether to take the matter.' },
        ],
        sampleConversation: [
            { speaker: 'agent', text: 'Thank you for calling Hale and Porter. I’m the firm’s virtual assistant. I can’t give legal advice, but I can take your details for an attorney. What happened?' },
            { speaker: 'caller', text: 'I was rear-ended last Tuesday and my neck still hurts.' },
            { speaker: 'agent', text: 'I’m sorry to hear that. Have you seen a doctor, and do you know the other driver’s name?' },
            { speaker: 'caller', text: 'I went to urgent care the next day. His name was on the police report.' },
            { speaker: 'agent', text: 'Thank you. Please keep that report handy. What’s the best number for our team to call you back on?' },
        ],
        useCases: ['New client intake', 'After-hours calls', 'Consultation requests', 'Office hours and directions', 'Urgent call routing', 'Consultation reminders'],
        setup: [
            'A phone number for intake calls',
            'Your intake questions for each practice area',
            'What the agent must never say, and how it should introduce itself',
            'Which calls are urgent, and who they go to',
        ],
        goodToKnow: [
            'The agent collects information. It should not give legal advice, judge a case or agree to represent anyone, and it cannot run a conflict check.',
            'Callers may share sensitive details. Review confidentiality, call recording consent and your bar’s advertising rules before you go live. Some US states require everyone on a call to agree to recording.',
            'There is no direct integration with practice-management software such as Clio or MyCase. A webhook can send intake details to tools that accept them.',
        ],
        faqs: [
            { question: 'Will the AI give legal advice?', answer: 'It should not, and you set that rule in its instructions. Like any AI it can make mistakes, so test it with hard questions before launch and review transcripts regularly.' },
            { question: 'Does it integrate with Clio or MyCase?', answer: 'Not directly. After each call a webhook can send the summary and details to any tool that accepts webhooks, including automation tools like Zapier and Make.' },
            { question: 'Can it do conflict checks?', answer: 'No. It can ask for the names of the other parties so your team can run the check before calling back.' },
            { question: 'Will callers know it is an AI?', answer: 'You write the greeting. For law firms we suggest saying so in the first sentence, so nobody mistakes the call for talking to an attorney.' },
        ],
        examplePrompt: 'A calm intake assistant for a personal injury firm that says it is a virtual assistant and gives no legal advice, asks what happened, when and who was involved, and takes the best number for a callback.',
    },
    automotive: {
        slug: 'automotive',
        name: 'Auto dealers and repair shops',
        title: 'AI Voice Agents for Auto Dealers and Repair Shops',
        headline: 'Pick up every service and sales call',
        description: 'An AI assistant that takes service requests, answers common questions, qualifies car buyers, and sends each caller to the right person.',
        metaDescription: 'AI voice agents for car dealers and repair shops: answer service and sales calls 24/7, take appointment requests, and route callers to the right team.',
        icon: Car,
        problem: 'Service advisors are at the counter, sales staff are on test drives, and the phone keeps ringing. Callers sit on hold or give up. An AI assistant answers right away, sorts service from sales, and collects what your team needs to help on the first call back.',
        benefits: [
            { title: 'No more hold music', description: 'Calls are answered right away, including the Monday morning rush and after closing.' },
            { title: 'Service requests captured', description: 'The agent asks for the make, model, year, mileage and the problem, plus when the customer can bring the car in.' },
            { title: 'Calls go to the right desk', description: 'Service, parts and sales can each have a transfer number, with rules for who gets which call.' },
            { title: 'Buyers qualified', description: 'It asks what they’re looking for, their budget, whether they have a trade-in and when they want to buy.' },
            { title: 'Appointments booked', description: 'After the call, a workflow can book the next open slot in GoHighLevel or Google Calendar, or email your advisor.' },
            { title: 'Fast calls to online leads', description: 'When a new lead reaches GoHighLevel, a trigger can start an outbound call inside your calling hours.' },
        ],
        callFlow: [
            { title: 'Customer calls', description: 'The agent answers and finds out whether it’s about service, parts or buying a car.' },
            { title: 'Agent gathers the details', description: 'Vehicle, problem and timing for service. Budget, trade-in and timeline for sales.' },
            { title: 'The call goes where it should', description: 'It transfers when someone needs a person now, or takes the request when they don’t.' },
            { title: 'Your team follows up', description: 'The summary is emailed or added to the contact in your CRM.' },
        ],
        sampleConversation: [
            { speaker: 'agent', text: 'Thanks for calling Lakeside Auto. This is the virtual assistant. Is this about service or buying a car?' },
            { speaker: 'caller', text: 'Service. My brakes are squealing.' },
            { speaker: 'agent', text: 'Got it. What’s the year, make and model, and is the car still stopping normally?' },
            { speaker: 'caller', text: 'It’s a 2019 Honda CR-V. It stops fine, it’s just loud.' },
            { speaker: 'agent', text: 'Thanks. When could you bring it in? I’ll pass this to a service advisor, who will call you to confirm a time.' },
        ],
        useCases: ['Service requests', 'After-hours calls', 'Department routing', 'Buyer qualification', 'Hours and directions', 'Online lead follow-up', 'Maintenance reminders'],
        setup: [
            'A phone number, or one per department',
            'Your services, hours, location and common questions for the knowledge base',
            'The transfer numbers for service, parts and sales',
            'GoHighLevel (optional, for automatic CRM updates and lead triggers)',
        ],
        goodToKnow: [
            'There is no direct integration with dealer management or shop software such as CDK, Reynolds or Tekmetric. A webhook can send call details to tools that accept them.',
            'It doesn’t see your live inventory. It answers from the knowledge base you maintain, so have it confirm availability with your sales team.',
            'Outbound calls must follow your local telemarketing rules, including consent and do-not-call lists. Calling windows help, but compliance is your responsibility.',
        ],
        faqs: [
            { question: 'Can it check if a car is still available?', answer: 'Not from a live inventory feed. It can answer from the details you add to its knowledge base, take the buyer’s information and have sales confirm.' },
            { question: 'Can it book a service appointment?', answer: 'Yes, if you book in GoHighLevel or Google Calendar. With live booking, the agent checks open times and books during the call. Or a workflow can book the next open slot afterwards. It does not write to dealer or shop management systems.' },
            { question: 'Can it send calls to different departments?', answer: 'Yes. On the agent’s Transfers tab, add a number for service, parts and sales, and say when to use each one. An agent can have up to five.' },
            { question: 'Will it quote repair prices?', answer: 'Only if you give it fixed prices, such as an oil change. For anything that needs an inspection, have it take the details and offer an appointment.' },
        ],
        examplePrompt: 'A helpful assistant for a repair shop that asks for the year, make, model and what’s wrong, takes the caller’s preferred drop-off time, and transfers questions about a car already in the shop to the service desk.',
    },
    sales: {
        slug: 'sales',
        name: 'Sales teams',
        title: 'AI Voice Agents for Sales Teams',
        headline: 'Follow up with every lead, automatically',
        description: 'AI agents that call new and cold leads, qualify them, book meetings, and log every conversation in your CRM.',
        metaDescription: 'AI voice agents for sales teams: CRM-triggered and scheduled outbound calls, lead qualification, meeting booking, and automatic call logging in GoHighLevel.',
        icon: Users,
        problem: 'Most leads never get a second call. Reps prioritize the hottest deals, and everyone else goes cold in the CRM. An AI agent calls every lead on time, has the first qualifying conversation, and only sends the ones worth a rep’s time back to your team.',
        benefits: [
            { title: 'Calls that start themselves', description: 'Upload a list and start a campaign, trigger a call from a GoHighLevel workflow, or schedule calls ahead of time.' },
            { title: 'Respectful calling hours', description: 'Calls go out from 9 AM to 8 PM, Monday to Friday, on each lead’s own clock, unless you change the hours.' },
            { title: 'Qualification on your terms', description: 'Write your qualifying questions and objection handling in plain English. The agent follows them and records the answers.' },
            { title: 'Meetings booked', description: 'A workflow books the meeting in your GoHighLevel or Google calendar, then emails your rep.' },
            { title: 'Every call logged', description: 'Transcripts, summaries, tags, lead scores and pipeline updates are written to the contact in your CRM.' },
            { title: 'Test your scripts', description: 'Split outbound calls between prompt versions with A/B experiments, and see which one gets better results.' },
        ],
        callFlow: [
            { title: 'A lead is ready', description: 'A campaign, a CRM trigger, a schedule or an API call starts the outbound call.' },
            { title: 'Agent has the conversation', description: 'It introduces your offer, asks your qualifying questions and handles common objections.' },
            { title: 'Outcome is recorded', description: 'Tags, lead score, notes and pipeline stage update in GoHighLevel.' },
            { title: 'Reps take it from there', description: 'Qualified leads get a booked meeting and your rep gets an email; the rest stay organized for later.' },
        ],
        sampleConversation: [
            { speaker: 'agent', text: 'Hi Morgan, this is Alex from Northwind. You asked about our scheduling software yesterday. Is now a good time?' },
            { speaker: 'caller', text: 'Sure, I have a couple of minutes.' },
            { speaker: 'agent', text: 'Thanks. How many people on your team handle scheduling today, and what are you using?' },
            { speaker: 'caller', text: 'About eight of us, mostly spreadsheets.' },
            { speaker: 'agent', text: 'That’s exactly what we help with. Would a 20-minute demo with our team this week be useful? I’ll have someone reach out to set it up.' },
        ],
        useCases: ['New-lead follow-up', 'Appointment setting', 'Lead qualification', 'Cold-lead re-engagement', 'Event and webinar reminders', 'Customer check-ins'],
        setup: [
            'Retell AI or Vapi for outbound calls (ElevenLabs agents are inbound and web only in BuildVoiceAI)',
            'A phone number to call from',
            'Your pitch, qualifying questions and common objections',
            'A contact list as a CSV file, or GoHighLevel to trigger calls and log results',
        ],
        goodToKnow: [
            'Outbound calling is regulated (for example, consent rules for AI voices and do-not-call lists in the US). Only call leads you have permission to contact.',
            'Campaigns and GoHighLevel triggers need the Growth plan or higher, and the API needs the Agency plan. A campaign can call up to 1,000 people.',
        ],
        faqs: [
            { question: 'How do outbound calls get started?', answer: 'From a campaign you start with an uploaded list, from a GoHighLevel workflow (for example, a new lead or a stage change), from a scheduled call, or through the API.' },
            { question: 'Can I upload a list to call?', answer: 'Yes, on the Growth plan and up. Upload a CSV file of up to 1,000 people, pick an agent, and the campaign calls them at a steady pace inside your calling hours. You confirm that everyone on the list agreed to be called.' },
            { question: 'Will it call people at night?', answer: 'Not unless you change the settings. Calling hours are on by default, from 9 AM to 8 PM, Monday to Friday. A call outside them waits for the next allowed time on the lead’s own clock.' },
            { question: 'Which voice providers support outbound?', answer: 'Retell AI and Vapi. ElevenLabs agents in BuildVoiceAI handle inbound and web calls.' },
        ],
        examplePrompt: 'A sales agent that follows up with new leads, asks about their team size, current tools and budget, handles common objections, and books a demo.',
    },
    'customer-support': {
        slug: 'customer-support',
        name: 'Customer support',
        title: 'AI Voice Agents for Customer Support',
        headline: 'Answer routine calls and pass the rest to your team',
        description: 'AI agents that answer common support questions from your help content, hand complex calls to your team, and log every conversation where your team works.',
        metaDescription: 'AI voice agents for customer support: answer FAQs from your knowledge base 24/7, transfer complex calls to a human, and log transcripts to your CRM or helpdesk.',
        icon: Headphones,
        problem: 'A large share of support calls ask the same questions: hours, order status, how to reset something, what the policy is. Your team answers them over and over while harder issues wait in the queue. An AI agent takes the routine calls around the clock and passes the rest to a person.',
        benefits: [
            { title: 'Answers from your help content', description: 'Add your FAQs, policies and help articles to the knowledge base. The agent answers from them in natural conversation.' },
            { title: 'Open 24/7', description: 'Nights, weekends and holidays get answered, with no hold music.' },
            { title: 'Hand-off to a human', description: 'Define when to escalate, such as billing disputes or upset callers, and the agent transfers the call to your team.' },
            { title: 'Issues logged where you work', description: 'After each call, the transcript and summary go to the contact in your CRM, or any helpdesk that accepts webhooks.' },
            { title: 'Callbacks and follow-ups', description: 'Schedule a callback, or email your team the details when the caller needs one.' },
            { title: 'See what callers ask', description: 'Call analytics and transcripts show which questions come up most, so you can improve your help content.' },
        ],
        callFlow: [
            { title: 'Customer calls', description: 'Your support line rings to the AI agent first, any time of day.' },
            { title: 'Agent answers or escalates', description: 'Routine questions are answered from your knowledge base; complex ones transfer to your team.' },
            { title: 'Everything is logged', description: 'Transcript, summary and sentiment go to your CRM, or to your helpdesk via webhook.' },
            { title: 'You improve over time', description: 'Review calls, update the knowledge base, and adjust the agent’s instructions when the same question keeps going wrong.' },
        ],
        sampleConversation: [
            { speaker: 'agent', text: 'Thanks for calling Acme support. What can I help you with today?' },
            { speaker: 'caller', text: 'I need to return a jacket I bought last week.' },
            { speaker: 'agent', text: 'No problem. Returns are free within 30 days. You can start one from the Orders page on our website, and the label is emailed to you. Anything else?' },
            { speaker: 'caller', text: 'Actually, I was also charged twice.' },
            { speaker: 'agent', text: 'I’m sorry about that. Let me connect you with our billing team now.' },
        ],
        useCases: ['FAQ answers', 'Policy questions', 'Return and order help', 'After-hours support', 'Callback requests', 'Escalation to humans'],
        setup: [
            'Your FAQs, policies and help articles for the knowledge base',
            'Escalation rules and the number to transfer to',
            'Where call logs should go: CRM, or your helpdesk via webhook',
            'A support phone number',
        ],
        goodToKnow: [
            'Order status and account lookups need data the agent can reach. Without a custom integration, it can only answer from the knowledge base and take a message.',
            'There is no native helpdesk integration (such as Zendesk). Use the webhook action to create tickets in tools that accept webhooks.',
        ],
        faqs: [
            { question: 'Can it create support tickets?', answer: 'There is no native helpdesk integration, but a post-call webhook can send the transcript and summary to any helpdesk or automation tool that accepts webhooks. It can also log to your CRM.' },
            { question: 'How does escalation work?', answer: 'On the agent’s Transfers tab, add your team’s number and say when to use it. The agent then passes those calls on. Your team gets the call itself, and the transcript and summary appear in the dashboard after it ends.' },
            { question: 'Where does the agent get its answers?', answer: 'From the knowledge base you upload: FAQs, policies and help articles. Update it any time.' },
            { question: 'Can I see what customers are calling about?', answer: 'Yes. Every call has a transcript and summary, and the analytics dashboard shows volume, duration, outcomes and sentiment.' },
        ],
        examplePrompt: 'A customer support agent that answers questions about returns, shipping and billing from our help articles, and transfers billing disputes or upset callers to a manager.',
    },
};

/** True for every industry, so every solutions page shows them */
export const PLAN_NOTES = [
    'Connecting GoHighLevel or Google Calendar needs the Growth plan or higher. The free trial includes both.',
    'Transfers and booking during a call work with Retell and Vapi agents, not ElevenLabs.',
];

export const ALL_SOLUTIONS = Object.values(SOLUTIONS);
