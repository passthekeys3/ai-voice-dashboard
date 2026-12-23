'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { loadClient } from '@/lib/supabase/on-demand';
import { HEARD_OPTIONS, heardMetadata, isAiSource } from '@/lib/marketing/heard';

/** Optional, asked once after sign-up. The answer is saved to the person's own auth metadata. */
export function HeardQuestion() {
    const [heardFrom, setHeardFrom] = useState('');
    const [aiPrompt, setAiPrompt] = useState('');
    const [done, setDone] = useState(false);

    const save = async (choice: string, prompt: string) => {
        // Never worth interrupting setup for, so a failure is silent
        await loadClient().then((supabase) => supabase.auth.updateUser({ data: heardMetadata(choice, prompt) })).catch(() => {});
    };

    if (done) return <p className="text-sm text-muted-foreground">Thanks, that helps.</p>;

    return (
        <div className="space-y-2 border-t pt-4">
            <Label htmlFor="heardFrom" className="font-normal text-muted-foreground">
                How did you hear about us? (optional)
            </Label>
            <select
                id="heardFrom"
                value={heardFrom}
                onChange={(e) => {
                    setHeardFrom(e.target.value);
                    if (!e.target.value) return;
                    void save(e.target.value, '');
                    if (!isAiSource(e.target.value)) setDone(true);
                }}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
                <option value="">Choose one</option>
                {HEARD_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                ))}
            </select>
            {isAiSource(heardFrom) && (
                <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void save(heardFrom, aiPrompt);
                        setDone(true);
                    }}
                >
                    <Input
                        aria-label="What did you ask it?"
                        maxLength={500}
                        placeholder="What did you ask it? Roughly is fine"
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                    />
                    <Button type="submit" variant="outline">Send</Button>
                </form>
            )}
        </div>
    );
}
