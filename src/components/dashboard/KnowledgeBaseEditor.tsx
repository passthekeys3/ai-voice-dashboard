'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { Loader2, Plus, Trash2, FileText, Link, Type, Database, Upload } from 'lucide-react';
import { PROVIDER_LABELS } from '@/lib/constants/config';
import type { AttachedVapiKB } from '@/lib/providers/vapi-kb';
import type { VoiceProvider } from '@/types';
import { errorText } from '@/lib/error-text';

interface KBSource {
    source_id: string;
    source_type: 'file' | 'url' | 'text';
    source_name?: string;
    source_url?: string;
    content?: string;
    status?: string;
}

interface KnowledgeBase {
    knowledge_base_id: string;
    knowledge_base_name: string;
    status: string;
    knowledge_base_model?: string;
    knowledge_base_sources?: KBSource[];
}

interface KnowledgeBaseEditorProps {
    agentId: string;
    provider: VoiceProvider;
}

const FILE_SIZE_LIMITS: Record<string, { max: number; label: string }> = {
    retell: { max: 50 * 1024 * 1024, label: '50MB' },
    vapi: { max: 10 * 1024 * 1024, label: '10MB' },
    bland: { max: 10 * 1024 * 1024, label: '10MB' },
};

const ACCEPTED_FILE_TYPES = '.pdf,.docx,.doc,.txt,.csv,.md,.tsv,.json,.xml';

/** Knowledge added to the agent in Vapi itself. Shown, not editable, because other agents may share it. */
function FromVapi({ attached }: { attached: AttachedVapiKB[] }) {
    if (attached.length === 0) return null;
    return (
        <div className="space-y-2">
            <h3 className="text-sm font-medium">Set up in Vapi</h3>
            {attached.map((kb, i) => (
                <div key={i} className="rounded-lg border p-3 space-y-2">
                    <div>
                        <p className="text-sm font-medium break-words">{kb.name}</p>
                        {kb.description && <p className="text-xs text-muted-foreground break-words">{kb.description}</p>}
                        {(kb.model || kb.tool_name) && (
                            <p className="text-xs text-muted-foreground break-words">
                                {[kb.model && `Search model: ${kb.model}`, kb.tool_name && `Tool: ${kb.tool_name}`].filter(Boolean).join(' · ')}
                            </p>
                        )}
                    </div>
                    {kb.files.length > 0 && (
                        <ul className="space-y-1">
                            {kb.files.map((file, j) => (
                                <li key={j} className="flex items-center gap-2 text-sm">
                                    <FileText className="h-4 w-4 shrink-0 text-purple-500" />
                                    <span className="min-w-0 break-words">{file.name}</span>
                                    {file.status !== 'done' && <span className="text-xs text-muted-foreground">({file.status})</span>}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            ))}
            <p className="text-xs text-muted-foreground">
                Change these in the{' '}
                <a href="https://dashboard.vapi.ai" target="_blank" rel="noopener noreferrer" className="underline">Vapi dashboard</a>.
            </p>
        </div>
    );
}

export function KnowledgeBaseEditor({ agentId, provider }: KnowledgeBaseEditorProps) {
    const [kb, setKb] = useState<KnowledgeBase | null>(null);
    const [attached, setAttached] = useState<AttachedVapiKB[]>([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [addingSource, setAddingSource] = useState(false);
    const [deletingSource, setDeletingSource] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Form state for adding sources
    const [textTitle, setTextTitle] = useState('');
    const [textContent, setTextContent] = useState('');
    const [url, setUrl] = useState('');
    const [autoRefresh, setAutoRefresh] = useState(false);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Provider capabilities
    const supportsText = provider === 'retell' || provider === 'bland';
    const supportsUrl = provider === 'retell' || provider === 'bland';
    const supportsFile = true; // All providers support file upload

    // Calculate tab count for grid layout
    const tabCount = 1 + (supportsText ? 1 : 0) + (supportsUrl ? 1 : 0) + (supportsFile ? 1 : 0);

    const fetchKB = useCallback(async () => {
        try {
            const response = await fetch(`/api/agents/${agentId}/knowledge-base`);
            if (!response.ok) {
                throw new Error('Failed to fetch knowledge base');
            }
            const data = await response.json();
            setKb(data.data);
            setAttached(data.attached ?? []);
        } catch (error) {
            console.error('Error fetching KB:', error);
            setKb(null);
        } finally {
            setLoading(false);
        }
    }, [agentId]);

    useEffect(() => {
        fetchKB();
    }, [fetchKB]);

    const createKB = async () => {
        setCreating(true);
        setError(null);
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 15000);
            const response = await fetch(`/api/agents/${agentId}/knowledge-base`, {
                method: 'POST',
                signal: controller.signal,
            });
            clearTimeout(timeoutId);
            const data = await response.json();
            if (response.ok) {
                setKb(data.data);
            } else {
                setError(errorText(data, 'Failed to create knowledge base'));
            }
        } catch (err) {
            console.error('Error creating KB:', err);
            if (err instanceof DOMException && err.name === 'AbortError') {
                setError('Request timed out. The server may be busy — please try again.');
            } else {
                setError(err instanceof Error ? err.message : 'Failed to create knowledge base');
            }
        } finally {
            setCreating(false);
        }
    };

    const addTextSource = async () => {
        if (!textTitle.trim() || !textContent.trim()) return;

        setAddingSource(true);
        setError(null);
        try {
            const response = await fetch(`/api/agents/${agentId}/knowledge-base/sources`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: 'text',
                    title: textTitle,
                    content: textContent,
                }),
            });
            if (response.ok) {
                setTextTitle('');
                setTextContent('');
                fetchKB();
            } else {
                const data = await response.json();
                setError(errorText(data, 'Failed to add text source'));
            }
        } catch (err) {
            console.error('Error adding text source:', err);
            setError(err instanceof Error ? err.message : 'Failed to add text source');
        } finally {
            setAddingSource(false);
        }
    };

    const addUrlSource = async () => {
        if (!url.trim()) return;

        setAddingSource(true);
        setError(null);
        try {
            const response = await fetch(`/api/agents/${agentId}/knowledge-base/sources`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: 'url',
                    url,
                    enableAutoRefresh: autoRefresh,
                }),
            });
            if (response.ok) {
                setUrl('');
                setAutoRefresh(false);
                fetchKB();
            } else {
                const data = await response.json();
                setError(errorText(data, 'Failed to add URL source'));
            }
        } catch (err) {
            console.error('Error adding URL source:', err);
            setError(err instanceof Error ? err.message : 'Failed to add URL source');
        } finally {
            setAddingSource(false);
        }
    };

    const uploadFile = async () => {
        if (!selectedFile) return;

        // Client-side file size validation
        const limit = FILE_SIZE_LIMITS[provider];
        if (selectedFile.size > limit.max) {
            setError(`File too large. Maximum size for ${PROVIDER_LABELS[provider]} is ${limit.label}.`);
            return;
        }

        setAddingSource(true);
        setError(null);
        try {
            const formData = new FormData();
            formData.append('file', selectedFile);

            const response = await fetch(`/api/agents/${agentId}/knowledge-base/sources`, {
                method: 'POST',
                body: formData,
            });
            if (response.ok) {
                setSelectedFile(null);
                if (fileInputRef.current) fileInputRef.current.value = '';
                fetchKB();
            } else {
                const data = await response.json();
                setError(errorText(data, 'Failed to upload file'));
            }
        } catch (err) {
            console.error('Error uploading file:', err);
            setError(err instanceof Error ? err.message : 'Failed to upload file');
        } finally {
            setAddingSource(false);
        }
    };

    const deleteSource = async (sourceId: string) => {
        setDeletingSource(sourceId);
        try {
            const response = await fetch(`/api/agents/${agentId}/knowledge-base/sources/${encodeURIComponent(sourceId)}`, {
                method: 'DELETE',
            });
            if (response.ok) {
                fetchKB();
            }
        } catch (error) {
            console.error('Error deleting source:', error);
        } finally {
            setDeletingSource(null);
        }
    };

    if (loading) {
        return (
            <Card>
                <CardContent className="flex items-center justify-center py-8">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </CardContent>
            </Card>
        );
    }

    if (!kb) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <Database className="h-5 w-5" />
                        Knowledge Base
                    </CardTitle>
                    <CardDescription>
                        {supportsText ? 'Add documents, URLs, or text' : 'Add documents'} to enhance your agent&apos;s responses
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    <FromVapi attached={attached} />
                    <Button onClick={createKB} disabled={creating}>
                        {creating ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Creating...
                            </>
                        ) : (
                            <>
                                <Plus className="mr-2 h-4 w-4" />
                                Create Knowledge Base
                            </>
                        )}
                    </Button>
                    {error && (
                        <div className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950 p-3 rounded-lg">
                            {error}
                        </div>
                    )}
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Database className="h-5 w-5" />
                    Knowledge Base
                </CardTitle>
                <CardDescription>
                    Status: <span className="capitalize">{kb.status}</span> ·
                    {kb.knowledge_base_sources?.length || 0} sources
                    {kb.knowledge_base_model && <> · Search model: {kb.knowledge_base_model}</>}
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <FromVapi attached={attached} />
                {provider === 'vapi' && !!kb.knowledge_base_sources?.length && (
                    <p className="text-xs text-muted-foreground">
                        Tell the agent to use these files. For example, add this to its prompt: &ldquo;Before answering questions
                        about our services, prices or policies, use the search_knowledge_base tool.&rdquo;
                    </p>
                )}
                {error && (
                    <div className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950 p-3 rounded-lg">
                        {error}
                    </div>
                )}
                <Tabs defaultValue="sources" className="w-full">
                    <TabsList className={`grid w-full`} style={{ gridTemplateColumns: `repeat(${tabCount}, 1fr)` }}>
                        <TabsTrigger value="sources">Sources</TabsTrigger>
                        {supportsText && <TabsTrigger value="add-text">Add Text</TabsTrigger>}
                        {supportsUrl && <TabsTrigger value="add-url">Add URL</TabsTrigger>}
                        {supportsFile && <TabsTrigger value="add-file">Upload File</TabsTrigger>}
                    </TabsList>

                    <TabsContent value="sources" className="space-y-4">
                        {kb.knowledge_base_sources && kb.knowledge_base_sources.length > 0 ? (
                            <div className="space-y-2">
                                {kb.knowledge_base_sources.map((source) => (
                                    <div
                                        key={source.source_id}
                                        className="flex items-center justify-between p-3 rounded-lg border bg-slate-50 dark:bg-slate-900"
                                    >
                                        <div className="flex items-center gap-3">
                                            {source.source_type === 'text' && <Type className="h-4 w-4 text-blue-500" />}
                                            {source.source_type === 'url' && <Link className="h-4 w-4 text-green-500" />}
                                            {source.source_type === 'file' && <FileText className="h-4 w-4 text-purple-500" />}
                                            <div>
                                                <p className="text-sm font-medium">
                                                    {source.source_name || source.source_url || 'Untitled'}
                                                </p>
                                                <p className="text-xs text-muted-foreground capitalize">
                                                    {source.source_type} · {source.status}
                                                </p>
                                            </div>
                                        </div>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            onClick={() => deleteSource(source.source_id)}
                                            disabled={deletingSource === source.source_id}
                                            aria-label="Delete source"
                                        >
                                            {deletingSource === source.source_id ? (
                                                <Loader2 className="h-4 w-4 animate-spin" />
                                            ) : (
                                                <Trash2 className="h-4 w-4 text-red-500" />
                                            )}
                                        </Button>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-sm text-muted-foreground text-center py-4">
                                No sources added yet.
                                {provider === 'vapi'
                                    ? ' Upload files to train your agent.'
                                    : ' Add text, URLs, or files to train your agent.'}
                            </p>
                        )}
                    </TabsContent>

                    {supportsText && (
                        <TabsContent value="add-text" className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="text-title">Title</Label>
                                <Input
                                    id="text-title"
                                    value={textTitle}
                                    onChange={(e) => setTextTitle(e.target.value)}
                                    placeholder="e.g., Company FAQ, Product Info"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="text-content">Content</Label>
                                <Textarea
                                    id="text-content"
                                    value={textContent}
                                    onChange={(e) => setTextContent(e.target.value)}
                                    placeholder="Enter the knowledge content here..."
                                    rows={6}
                                />
                            </div>
                            <Button onClick={addTextSource} disabled={addingSource || !textTitle || !textContent}>
                                {addingSource ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        Adding...
                                    </>
                                ) : (
                                    <>
                                        <Plus className="mr-2 h-4 w-4" />
                                        Add Text
                                    </>
                                )}
                            </Button>
                        </TabsContent>
                    )}

                    {supportsUrl && (
                        <TabsContent value="add-url" className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="url">URL</Label>
                                <Input
                                    id="url"
                                    type="url"
                                    value={url}
                                    onChange={(e) => setUrl(e.target.value)}
                                    placeholder="https://example.com/page"
                                />
                            </div>
                            {provider === 'retell' && (
                                <div className="flex items-center space-x-2">
                                    <Switch
                                        id="auto-refresh"
                                        checked={autoRefresh}
                                        onCheckedChange={setAutoRefresh}
                                    />
                                    <Label htmlFor="auto-refresh">Auto-refresh every 12-24 hours</Label>
                                </div>
                            )}
                            {provider === 'bland' && (
                                <p className="text-xs text-muted-foreground">
                                    Bland will scrape the page content and add it to your knowledge base.
                                </p>
                            )}
                            <Button onClick={addUrlSource} disabled={addingSource || !url}>
                                {addingSource ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        Adding...
                                    </>
                                ) : (
                                    <>
                                        <Plus className="mr-2 h-4 w-4" />
                                        Add URL
                                    </>
                                )}
                            </Button>
                        </TabsContent>
                    )}

                    {supportsFile && (
                        <TabsContent value="add-file" className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="file-upload">File</Label>
                                <Input
                                    ref={fileInputRef}
                                    id="file-upload"
                                    type="file"
                                    accept={ACCEPTED_FILE_TYPES}
                                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                                    className="cursor-pointer"
                                />
                                <p className="text-xs text-muted-foreground">
                                    Supported: PDF, DOCX, TXT, CSV, MD, JSON, XML.
                                    Max size: {FILE_SIZE_LIMITS[provider].label} ({PROVIDER_LABELS[provider]}).
                                </p>
                            </div>
                            {selectedFile && (
                                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <FileText className="h-4 w-4" />
                                    <span>{selectedFile.name}</span>
                                    <span className="text-xs">
                                        ({(selectedFile.size / 1024).toFixed(0)} KB)
                                    </span>
                                </div>
                            )}
                            <Button onClick={uploadFile} disabled={addingSource || !selectedFile}>
                                {addingSource ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        Uploading...
                                    </>
                                ) : (
                                    <>
                                        <Upload className="mr-2 h-4 w-4" />
                                        Upload File
                                    </>
                                )}
                            </Button>
                        </TabsContent>
                    )}
                </Tabs>
            </CardContent>
        </Card>
    );
}
