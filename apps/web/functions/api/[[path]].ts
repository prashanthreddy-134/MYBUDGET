
const API_ORIGIN =
  'https://mybudget-api.prashanthportfolio.workers.dev';

const HOP_BY_HOP_HEADERS = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
];

export const onRequest = async ({
  request,
}: {
  request: Request;
}): Promise<Response> => {
  try {
    const incomingUrl = new URL(request.url);

    const upstreamUrl = new URL(
      `${incomingUrl.pathname}${incomingUrl.search}`,
      API_ORIGIN,
    );

    const headers = new Headers(request.headers);

    for (const header of HOP_BY_HOP_HEADERS) {
      headers.delete(header);
    }

    const init: RequestInit = {
      method: request.method,
      headers,
      redirect: 'manual',
    };

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = request.body;
    }

    const upstreamResponse = await fetch(
      new Request(upstreamUrl, init),
    );

    const responseHeaders = new Headers(upstreamResponse.headers);
    responseHeaders.set('Cache-Control', 'private, no-store');

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    });
  } catch {
    return Response.json(
      {
        error: {
          code: 'API_PROXY_ERROR',
          message: 'The API service is temporarily unavailable.',
        },
      },
      {
        status: 502,
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  }
};
