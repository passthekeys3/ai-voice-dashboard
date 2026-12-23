'use client';

import { useInView } from '@/hooks/useInView';

/**
 * Brand marks, shown grey and switching to brand colour on hover.
 *
 * Sources (all unmodified paths; only the fill is changed to currentColor
 * where the brand is a single colour):
 *   - HubSpot, Calendly, ElevenLabs, Slack: Simple Icons
 *   - HighLevel: the symbol lifted from HighLevel's published logo file
 *   - Retell: the dot mark from retellai.com
 *   - Vapi: vapi.ai/icon.svg
 *   - Bland: no downloadable vector mark found, so it is shown as text only
 * Brand names/marks belong to their owners; shown only to say we integrate.
 */

interface BrandProps {
    className?: string;
}

const svgProps = {
    xmlns: 'http://www.w3.org/2000/svg',
    height: 22,
    'aria-hidden': true,
} as const;

function GoHighLevelLogo({ className }: BrandProps) {
    return (
        <svg {...svgProps} viewBox="0 0 37.5 30.1" fill="none" className={className}>
            <path d="M29.6459 0L21.8371 7.70729H27.0573V30.0754H32.2345V12.0312L27.293 7.72427H32.2345V7.70729H37.4564L29.6459 0Z" fill="#17D94B" />
            <path d="M32.2345 7.72427H27.293L32.2345 12.0312V7.72427Z" fill="#0B6F26" />
            <path d="M15.6193 7.70729L7.8088 0L0 7.70729H5.2202V30.0482H10.3991V12.004L5.45756 7.69711H10.3991V7.70729H15.6193Z" fill="#FFD000" />
            <path d="M10.3991 7.69711H5.45756L10.3991 12.004V7.69711Z" fill="#855D19" />
            <path d="M26.543 18.4805L18.7342 10.7732L10.9237 18.4805H16.1456V30.0754H21.3228V22.7874L16.3813 18.4805H21.3228H26.543Z" fill="#2896FB" />
            <path d="M21.3228 18.4805H16.3813L21.3228 22.7874V18.4805Z" fill="#1C58A0" />
        </svg>
    );
}

function HubSpotLogo({ className }: BrandProps) {
    return (
        <svg {...svgProps} viewBox="0 0 24 24" fill="currentColor" className={className} style={{ color: '#FF7A59' }}>
            <path d="M18.164 7.93V5.084a2.198 2.198 0 001.267-1.978v-.067A2.2 2.2 0 0017.238.845h-.067a2.2 2.2 0 00-2.193 2.193v.067a2.196 2.196 0 001.252 1.973l.013.006v2.852a6.22 6.22 0 00-2.969 1.31l.012-.01-7.828-6.095A2.497 2.497 0 104.3 4.656l-.012.006 7.697 5.991a6.176 6.176 0 00-1.038 3.446c0 1.343.425 2.588 1.147 3.607l-.013-.02-2.342 2.343a1.968 1.968 0 00-.58-.095h-.002a2.033 2.033 0 102.033 2.033 1.978 1.978 0 00-.1-.595l.005.014 2.317-2.317a6.247 6.247 0 104.782-11.134l-.036-.005zm-.964 9.378a3.206 3.206 0 113.215-3.207v.002a3.206 3.206 0 01-3.207 3.207z" />
        </svg>
    );
}

function CalendlyLogo({ className }: BrandProps) {
    return (
        <svg {...svgProps} viewBox="0 0 24 24" fill="currentColor" className={className} style={{ color: '#006BFF' }}>
            <path d="M19.655 14.262c.281 0 .557.023.828.064 0 .005-.005.01-.005.014-.105.267-.234.534-.381.786l-1.219 2.106c-1.112 1.936-3.177 3.127-5.411 3.127h-2.432c-2.23 0-4.294-1.191-5.412-3.127l-1.218-2.106a6.251 6.251 0 0 1 0-6.252l1.218-2.106C6.736 4.832 8.8 3.641 11.035 3.641h2.432c2.23 0 4.294 1.191 5.411 3.127l1.219 2.106c.147.252.271.519.381.786 0 .004.005.009.005.014-.267.041-.543.064-.828.064-1.816 0-2.501-.607-3.291-1.306-.764-.676-1.711-1.517-3.44-1.517h-1.029c-1.251 0-2.387.455-3.2 1.278-.796.805-1.233 1.904-1.233 3.099v1.411c0 1.196.437 2.295 1.233 3.099.813.823 1.949 1.278 3.2 1.278h1.034c1.729 0 2.676-.841 3.439-1.517.791-.703 1.471-1.306 3.287-1.301Zm.005-3.237c.399 0 .794-.036 1.179-.11-.002-.004-.002-.01-.002-.014-.073-.414-.193-.823-.349-1.218.731-.12 1.407-.396 1.986-.819 0-.004-.005-.013-.005-.018-.331-1.085-.832-2.101-1.489-3.03-.649-.915-1.435-1.719-2.331-2.395-1.867-1.398-4.088-2.138-6.428-2.138-1.448 0-2.855.28-4.175.841-1.273.543-2.423 1.315-3.407 2.299S2.878 6.552 2.341 7.83c-.557 1.324-.842 2.726-.842 4.175 0 1.448.281 2.855.842 4.174.542 1.274 1.314 2.423 2.298 3.407s2.129 1.761 3.407 2.299c1.324.556 2.727.841 4.175.841 2.34 0 4.561-.74 6.428-2.137a10.815 10.815 0 0 0 2.331-2.396c.652-.929 1.158-1.949 1.489-3.03 0-.004.005-.014.005-.018-.579-.423-1.255-.699-1.986-.819.161-.395.276-.804.349-1.218.005-.009.005-.014.005-.023.869.166 1.692.506 2.404 1.035.685.505.552 1.075.446 1.416C22.184 20.437 17.619 24 12.221 24c-6.625 0-12-5.375-12-12s5.37-12 12-12c5.398 0 9.963 3.563 11.471 8.464.106.341.239.915-.446 1.421-.717.529-1.535.873-2.404 1.034.128.716.128 1.45 0 2.166-.387-.074-.782-.11-1.182-.11-4.184 0-3.968 2.823-6.736 2.823h-1.029c-1.899 0-3.15-1.357-3.15-3.095v-1.411c0-1.738 1.251-3.094 3.15-3.094h1.034c2.768 0 2.552 2.823 6.731 2.827Z" />
        </svg>
    );
}

function SlackLogo({ className }: BrandProps) {
    return (
        <svg {...svgProps} viewBox="0 0 24 24" fill="currentColor" className={className} style={{ color: '#4A154B' }}>
            <path d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zm1.271 0a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313zM8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zm0 1.271a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312zm10.122 2.521a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zm-1.268 0a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312zm-2.523 10.122a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zm0-1.268a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z" />
        </svg>
    );
}

function RetellLogo({ className }: BrandProps) {
    return (
        <svg {...svgProps} viewBox="0 0 25.2746 26" fill="currentColor" className={className} style={{ color: '#1A1B45' }}>
            <path d="M11.6259 23.5703C11.6259 22.2287 10.569 21.1406 9.2651 21.1406C7.9599 21.1406 6.903 22.2287 6.903 23.5703C6.903 24.9119 7.9612 26 9.2651 26C10.569 26 11.6259 24.9119 11.6259 23.5703Z" />
            <path d="M18.3781 23.5703C18.3781 22.2274 17.3199 21.1406 16.0147 21.1406C14.7108 21.1406 13.6539 22.2287 13.6539 23.5703C13.6539 24.9119 14.7108 26 16.0147 26C17.3199 26 18.3781 24.9119 18.3781 23.5703Z" />
            <path d="M4.7242 16.4749C4.7242 15.1333 3.6673 14.0452 2.3621 14.0452C1.0582 14.0452 0 15.1333 0 16.4749C0 17.8165 1.0582 18.9046 2.3621 18.9046C3.6673 18.9046 4.7242 17.8165 4.7242 16.4749Z" />
            <path d="M25.2746 16.4749C25.2746 15.1333 24.2164 14.0452 22.9125 14.0452C21.6086 14.0452 20.5517 15.1333 20.5517 16.4749C20.5517 17.8165 21.6086 18.9046 22.9125 18.9046C24.2164 18.9046 25.2746 17.8165 25.2746 16.4749Z" />
            <path d="M4.7242 9.5238C4.7242 8.1822 3.6673 7.0941 2.3621 7.0941C1.0582 7.0941 0 8.1822 0 9.5238C0 10.8654 1.0582 11.9535 2.3621 11.9535C3.6673 11.9535 4.7242 10.8654 4.7242 9.5238Z" />
            <path d="M25.2746 9.5238C25.2746 8.1822 24.2164 7.0941 22.9125 7.0941C21.6086 7.0941 20.5517 8.1822 20.5517 9.5238C20.5517 10.8654 21.6086 11.9535 22.9125 11.9535C24.2164 11.9535 25.2746 10.8654 25.2746 9.5238Z" />
            <path d="M11.6259 2.4297C11.6259 1.0881 10.569 0 9.2651 0C7.9599 0 6.903 1.0881 6.903 2.4297C6.903 3.7713 7.9599 4.8594 9.2651 4.8594C10.569 4.8594 11.6259 3.7713 11.6259 2.4297Z" />
            <path d="M18.3781 2.4297C18.3781 1.0881 17.3199 0 16.0147 0C14.7108 0 13.6539 1.0881 13.6539 2.4297C13.6539 3.7713 14.7108 4.8594 16.0147 4.8594C17.3199 4.8594 18.3781 3.7713 18.3781 2.4297Z" />
        </svg>
    );
}

function VapiLogo({ className }: BrandProps) {
    // Official icon from vapi.ai/icon.svg (the "V" mark), without its dark tile
    return (
        <svg {...svgProps} viewBox="6 15 38 24" fill="currentColor" className={className} style={{ color: '#0A0A0A' }}>
            <path d="M21.273 23.48c1.599.82 3.418.402 4.576-.972a83 83 0 0 0 2.154-2.687 3.7 3.7 0 0 1 2.92-1.448c1.475 0 2.804.897 3.355 2.267l5.2 12.926c.068.17-.125.328-.273.221-1.557-1.113-6.364-4.48-10.017-6.273-1.565-.768-3.332-.4-4.442.945-.977 1.184-2.048 2.638-2.829 3.73a3.8 3.8 0 0 1-3.09 1.604 3.72 3.72 0 0 1-3.45-2.334l-6.83-17.04c-.073-.18.15-.342.293-.211 1.865 1.695 7.723 6.858 12.433 9.272" />
        </svg>
    );
}

function ElevenLabsLogo({ className }: BrandProps) {
    return (
        <svg {...svgProps} viewBox="0 0 24 24" fill="currentColor" className={className} style={{ color: '#000000' }}>
            <path d="M4.6035 0v24h4.9317V0zm9.8613 0v24h4.9317V0z" />
        </svg>
    );
}

// `soon`: built, but nobody can connect it until its app keys are in Vercel
const integrations: { name: string; soon?: boolean; Logo?: (props: BrandProps) => React.JSX.Element }[] = [
    { name: 'GoHighLevel', Logo: GoHighLevelLogo },
    { name: 'Retell', Logo: RetellLogo },
    { name: 'Vapi', Logo: VapiLogo },
    { name: 'Bland' }, // text only: no vector mark available
    { name: 'ElevenLabs', Logo: ElevenLabsLogo },
    { name: 'HubSpot', Logo: HubSpotLogo, soon: true },
    { name: 'Calendly', Logo: CalendlyLogo, soon: true },
    { name: 'Slack', Logo: SlackLogo, soon: true },
];

export function IntegrationLogosSection() {
    const { ref, isInView } = useInView({ threshold: 0.2 });

    return (
        <section ref={ref} className="py-12 sm:py-16 px-4 sm:px-6">
            <div className="max-w-5xl mx-auto">
                <p
                    className={`text-xs font-medium text-muted-foreground uppercase tracking-widest text-center mb-8 animate-on-scroll stagger-1 ${isInView ? 'is-visible' : ''}`}
                >
                    Works with your existing stack
                </p>
                <div
                    className={`grid grid-cols-2 sm:grid-cols-4 justify-items-start sm:justify-items-center gap-x-6 gap-y-6 sm:gap-x-10 max-w-3xl mx-auto animate-on-scroll stagger-2 ${isInView ? 'is-visible' : ''}`}
                >
                    {integrations.map(({ name, Logo, soon }) => (
                        <div
                            key={name}
                            className="flex items-center gap-2.5 text-muted-foreground grayscale opacity-60 hover:grayscale-0 hover:opacity-100 transition duration-200"
                        >
                            {Logo && <Logo />}
                            <span className="text-sm font-medium">
                                {name}
                                {soon && <span className="block text-xs font-normal">Coming soon</span>}
                            </span>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}
