import { handleMcpRequest } from '@/lib/mcp/handler';

// Drafting an agent waits for the AI and the voice provider
export const maxDuration = 120;

export { handleMcpRequest as GET, handleMcpRequest as POST, handleMcpRequest as DELETE };
