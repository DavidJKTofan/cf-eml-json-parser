type HeadersMap = Record<string, string | string[]>;

interface Attachment {
	filename?: string;
	contentType?: string;
	disposition?: string;
	size: number;
	contentBase64: string;
	headers: HeadersMap;
}

interface ParsedMessage {
	headers: HeadersMap;
	subject?: string;
	from?: string;
	to?: string | string[];
	cc?: string | string[];
	date?: string;
	messageId?: string;
	inReplyTo?: string;
	references?: string;
	text?: string;
	html?: string;
	attachments: Attachment[];
	parts?: any[];
}

// Utilities: splitHeadersBody, parseHeaders, parseHeaderParams, decodeMimeWord, decodeQuotedPrintable, decodeBase64ToUint8, uint8ToBase64, decodeBytesToString, parseAddressList, parsePart, parseEml

function splitHeadersBody(raw: string): { rawHeaders: string; body: string } {
	const standardized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
	const idx = standardized.indexOf('\n\n');
	if (idx === -1) return { rawHeaders: standardized, body: '' };
	return { rawHeaders: standardized.slice(0, idx), body: standardized.slice(idx + 2) };
}

function parseHeaders(rawHeaders: string): HeadersMap {
	const lines = rawHeaders.split('\n');
	const unfolded: string[] = [];
	for (const line of lines) {
		if (/^[ \t]/.test(line) && unfolded.length) unfolded[unfolded.length - 1] += '\n' + line.trim();
		else unfolded.push(line);
	}
	const headers: HeadersMap = {};
	for (const ln of unfolded) {
		const m = ln.match(/^([^:]+):\s*(.*)$/s);
		if (!m) continue;
		const name = m[1].trim();
		const value = m[2].trim();
		const key = name.toLowerCase();
		if (headers[key]) {
			const cur = headers[key];
			if (Array.isArray(cur)) cur.push(value);
			else headers[key] = [cur, value];
		} else {
			headers[key] = value;
		}
	}
	return headers;
}

function parseHeaderParams(headerValue = ''): { value: string; params: Record<string, string> } {
	const parts = headerValue.split(';');
	const value = (parts.shift() || '').trim().toLowerCase();
	const params: Record<string, string> = {};
	for (const p of parts) {
		const eq = p.indexOf('=');
		if (eq === -1) continue;
		let name = p.slice(0, eq).trim().toLowerCase();
		let val = p.slice(eq + 1).trim();
		if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
		params[name] = val;
	}
	return { value, params };
}

function decodeMimeWord(word: string): string {
	if (!/=\?.*\?[bqBQ]\?.*\?=/.test(word)) return word;
	return word.replace(/=\?([^?]+)\?([bqBQ])\?([^?]+)\?=/g, (_m: string, charset: string, enc: string, text: string) => {
		charset = (charset || 'utf-8').toLowerCase();
		enc = enc.toUpperCase();
		if (enc === 'B') {
			const b = atob(text.replace(/\s+/g, ''));
			const u8 = new Uint8Array(b.length);
			for (let i = 0; i < b.length; i++) u8[i] = b.charCodeAt(i);
			try {
				return new TextDecoder(charset).decode(u8);
			} catch {
				return new TextDecoder('utf-8').decode(u8);
			}
		} else {
			let t = text.replace(/_/g, ' ').replace(/=([A-Fa-f0-9]{2})/g, (_m2, hex) => String.fromCharCode(parseInt(hex, 16)));
			const u8 = new Uint8Array([...t].map((c) => c.charCodeAt(0)));
			try {
				return new TextDecoder(charset).decode(u8);
			} catch {
				return new TextDecoder('utf-8').decode(u8);
			}
		}
	});
}

function decodeQuotedPrintable(input: string): Uint8Array {
	const collapsed = input.replace(/=\r\n/g, '').replace(/=\n/g, '');
	const bytes: number[] = [];
	for (let i = 0; i < collapsed.length; i++) {
		const ch = collapsed[i];
		if (ch === '=' && i + 2 < collapsed.length) {
			const hex = collapsed.substr(i + 1, 2);
			if (/^[A-Fa-f0-9]{2}$/.test(hex)) {
				bytes.push(parseInt(hex, 16));
				i += 2;
				continue;
			}
		}
		bytes.push(collapsed.charCodeAt(i));
	}
	return new Uint8Array(bytes);
}

function decodeBase64ToUint8(s: string): Uint8Array {
	const clean = s.replace(/\s+/g, '');
	const binary = atob(clean);
	const u8 = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) u8[i] = binary.charCodeAt(i);
	return u8;
}

function uint8ToBase64(u8: Uint8Array): string {
	let s = '';
	for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
	return btoa(s);
}

function decodeBytesToString(u8: Uint8Array, charset = 'utf-8'): string {
	try {
		return new TextDecoder(charset).decode(u8);
	} catch {
		try {
			return new TextDecoder('utf-8').decode(u8);
		} catch {
			return String.fromCharCode(...u8.slice(0, 10000));
		}
	}
}

function parseAddressList(raw?: string | string[] | null): string | string[] | undefined {
	if (!raw) return undefined;
	if (Array.isArray(raw)) raw = raw.join(', ');
	const list: string[] = [];
	let cur = '';
	let inQuote = false;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i];
		if (ch === '"') inQuote = !inQuote;
		if (ch === ',' && !inQuote) {
			if (cur.trim()) list.push(decodeMimeWord(cur.trim()));
			cur = '';
		} else cur += ch;
	}
	if (cur.trim()) list.push(decodeMimeWord(cur.trim()));
	if (list.length === 0) return undefined;
	return list.length === 1 ? list[0] : list;
}

function parsePart(rawPart: string): { text?: string; html?: string; attachments: Attachment[]; parts?: any[]; headers: HeadersMap } {
	const { rawHeaders, body } = splitHeadersBody(rawPart);
	const headers = parseHeaders(rawHeaders);
	const { value: ctValue, params } = parseHeaderParams((headers['content-type'] as string) || 'text/plain; charset=utf-8');
	const cte = ((headers['content-transfer-encoding'] as string) || '').toLowerCase();
	const { value: dispValue, params: dispParams } = parseHeaderParams((headers['content-disposition'] as string) || '');

	const attachments: Attachment[] = [];
	let text: string | undefined;
	let html: string | undefined;
	const childParts: any[] = [];

	if (ctValue.startsWith('multipart/')) {
		const boundary = params['boundary'] || params['Boundary'] || '';
		if (boundary) {
			const markers = body.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split(`\n--${boundary}`);
			for (let i = 1; i < markers.length; i++) {
				let chunk = markers[i];
				if (chunk.startsWith('--')) chunk = chunk.replace(/^--.*$/s, '');
				if (chunk.startsWith('\n')) chunk = chunk.slice(1);
				if (!chunk.trim()) continue;
				const parsed = parsePart(chunk);
				if (parsed.text) text = text ? text + '\n' + parsed.text : parsed.text;
				if (parsed.html) html = html ? html + '\n' + parsed.html : parsed.html;
				parsed.attachments.forEach((a) => attachments.push(a));
				childParts.push(parsed);
			}
		}
	} else {
		let decodedBytes: Uint8Array;
		if (cte === 'base64') decodedBytes = decodeBase64ToUint8(body);
		else if (cte === 'quoted-printable' || cte === 'quotedprintable') decodedBytes = decodeQuotedPrintable(body);
		else decodedBytes = new Uint8Array(body.length).map((_, i) => body.charCodeAt(i));

		const isAttachment = dispValue === 'attachment' || !!dispParams['filename'] || !!params['name'];
		const filename = dispParams['filename'] || params['name'];

		if (ctValue.startsWith('text/')) {
			const charset = (params['charset'] || 'utf-8').replace(/["']/g, '');
			const decodedText = decodeBytesToString(decodedBytes, charset);
			if (ctValue === 'text/plain') text = decodedText;
			else if (ctValue === 'text/html') html = decodedText;
			else text = decodedText;
		} else if (isAttachment) {
			attachments.push({
				filename: decodeMimeWord(String(filename || '')).trim() || undefined,
				contentType: ctValue,
				disposition: dispValue || undefined,
				size: decodedBytes.length,
				contentBase64: uint8ToBase64(decodedBytes),
				headers,
			});
		}
	}

	return { text, html, attachments, parts: childParts.length ? childParts : undefined, headers };
}

export function parseEml(raw: string): ParsedMessage {
	const { rawHeaders, body } = splitHeadersBody(raw);
	const headers = parseHeaders(rawHeaders);
	const parsedTop = parsePart((rawHeaders + '\n\n' + body).replace(/\r\n/g, '\n'));
	return {
		headers,
		subject: headers['subject'] ? decodeMimeWord(String(headers['subject'])) : undefined,
		from: headers['from'] ? decodeMimeWord(String(headers['from'])) : undefined,
		to: parseAddressList(headers['to'] ? decodeMimeWord(String(headers['to'])) : undefined),
		cc: parseAddressList(headers['cc'] ? decodeMimeWord(String(headers['cc'])) : undefined),
		date: headers['date'] ? String(headers['date']) : undefined,
		messageId: headers['message-id'] ? String(headers['message-id']) : undefined,
		inReplyTo: headers['in-reply-to'] ? String(headers['in-reply-to']) : undefined,
		references: headers['references'] ? String(headers['references']) : undefined,
		text: parsedTop.text,
		html: parsedTop.html,
		attachments: parsedTop.attachments || [],
		parts: parsedTop.parts,
	};
}

// ------------------ HTTP Handler ------------------
async function handleFetch(request: Request): Promise<Response> {
	const corsHeaders = {
		'Access-Control-Allow-Origin': '*',
		'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
		'Access-Control-Allow-Headers': 'Content-Type, Accept',
	};

	if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
	const url = new URL(request.url);

	// Allow static assets to be served automatically (favicon.ico, index.html, etc.)
	if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/favicon.ico' || url.pathname.startsWith('/'))) {
		// Let Cloudflare Sites handle it
		return fetch(request);
	}

	if (request.method === 'POST' && url.pathname === '/parse') {
		const contentType = request.headers.get('Content-Type') || '';
		if (!contentType.includes('message/rfc822')) {
			return new Response(JSON.stringify({ error: 'Only .eml files are allowed' }), { status: 400, headers: corsHeaders });
		}

		const buf = await request.arrayBuffer();
		if (buf.byteLength > 30 * 1024 * 1024) {
			// 30MB limit
			return new Response(JSON.stringify({ error: 'File too large. Max 30MB' }), { status: 413, headers: corsHeaders });
		}

		const decoder = new TextDecoder('utf-8');
		const rawText = decoder.decode(buf);
		try {
			const parsed = parseEml(rawText);
			return new Response(JSON.stringify({ parsed }, null, 2), {
				status: 200,
				headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
			});
		} catch (err) {
			return new Response(JSON.stringify({ error: String(err) }), {
				status: 500,
				headers: { ...corsHeaders, 'Content-Type': 'application/json' },
			});
		}
	}

	return new Response(JSON.stringify({ error: 'Method Not Allowed' }), { status: 405, headers: corsHeaders });
}

export const fetch = handleFetch;
export default { fetch };
