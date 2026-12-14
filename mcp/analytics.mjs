// PostHog MCP analytics for the Champbeam adapter.
//
// Off unless POSTHOG_PROJECT_TOKEN is set (the project token, phc_...).
// POSTHOG_HOST is optional and defaults to PostHog Cloud US.
// Every tool call becomes one $mcp_tool_call event: tool name, duration and
// success. Arguments, results and error text are never sent, because they hold
// share URLs, page HTML, file names and file bytes. No extra arguments are
// added to the tool schemas.
import { PostHog, instrument } from '@posthog/mcp';

export function enableAnalytics(server) {
  const token = (process.env.POSTHOG_PROJECT_TOKEN || '').trim();
  if (!token) return null;
  try {
    const posthog = new PostHog(token, {
      host: (process.env.POSTHOG_HOST || 'https://us.i.posthog.com').trim(),
      // Analytics can never stall the adapter.
      requestTimeout: 3000,
      fetchRetryCount: 0,
    });
    instrument(server, posthog, {
      captureParameters: false,
      captureResponses: false,
      captureErrorMessages: false,
      context: false,
      enableConversationId: false,
      captureModel: false,
    });
    // Stdio clients may close stdin instead of sending a signal, so flush on
    // both before the process ends.
    let closing = false;
    const shutdown = () => {
      if (closing) return;
      closing = true;
      posthog.shutdown(2000).catch(() => {}).finally(() => process.exit(0));
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
    process.stdin.once('end', shutdown);
    return posthog;
  } catch {
    // Stdout belongs to the MCP protocol, so stay silent and run without analytics.
    return null;
  }
}
