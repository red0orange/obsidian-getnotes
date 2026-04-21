import { requestUrl, RequestUrlResponse } from "obsidian";

export type NoteTag = { id: string; name: string; type?: string };

export type Note = {
	id: string;
	title: string;
	content: string;
	note_type: "plain_text" | "link" | "img_text" | string;
	created_at: string;
	updated_at: string;
	tags: Array<string | NoteTag>;
	web_page?: { url: string; excerpt: string };
	image_urls?: string[];
};

export type NoteListPage = {
	notes: Note[];
	hasMore: boolean;
	nextCursor: string;
	total: number;
};

export type ApiOptions = {
	baseUrl: string;
	apiKey: string;
	clientId: string;
};

export class GetNotesApi {
	constructor(private opts: ApiOptions) {}

	async listNotes(sinceId: string, limit = 50): Promise<NoteListPage> {
		const qs = new URLSearchParams({
			since_id: sinceId || "0",
			limit: String(limit),
		}).toString();
		const res = await this.request(
			"GET",
			`/open/api/v1/resource/note/list?${qs}`,
		);
		const data = res.data ?? {};
		const notes = Array.isArray(data.notes) ? data.notes.map(normalizeNote) : [];
		return {
			notes,
			hasMore: Boolean(data.has_more),
			nextCursor: data.next_cursor != null ? String(data.next_cursor) : "",
			total: typeof data.total === "number" ? data.total : notes.length,
		};
	}

	async getNote(id: string): Promise<Note> {
		const qs = new URLSearchParams({ id }).toString();
		const res = await this.request(
			"GET",
			`/open/api/v1/resource/note/detail?${qs}`,
		);
		const raw = res.data?.note ?? res.data;
		return normalizeNote(raw);
	}

	private async request(
		method: "GET" | "POST",
		path: string,
		body?: unknown,
	): Promise<{ success: boolean; data: any; error?: { code: number; message: string } }> {
		const url = this.opts.baseUrl.replace(/\/+$/, "") + path;
		const backoffs = [1000, 2000, 4000];
		let lastError: unknown = null;

		for (let attempt = 0; attempt <= backoffs.length; attempt++) {
			let response: RequestUrlResponse;
			try {
				response = await requestUrl({
					url,
					method,
					headers: {
						Authorization: `Bearer ${this.opts.apiKey}`,
						"X-Client-ID": this.opts.clientId,
						"Content-Type": "application/json",
					},
					body: body != null ? JSON.stringify(body) : undefined,
					throw: false,
				});
			} catch (e) {
				lastError = e;
				if (attempt < backoffs.length) {
					await sleep(backoffs[attempt]);
					continue;
				}
				throw new Error(`Network error: ${(e as Error).message}`);
			}

			if (response.status === 429) {
				if (attempt < backoffs.length) {
					await sleep(backoffs[attempt]);
					continue;
				}
				throw new Error(`Rate limited (429) after ${backoffs.length} retries`);
			}
			if (response.status >= 400) {
				const msg = safeExtractError(response) ?? `HTTP ${response.status}`;
				throw new Error(msg);
			}
			const json = parseBigIntSafe(response.text);
			if (!json || typeof json !== "object") {
				throw new Error("Unexpected non-JSON response");
			}
			if (json.success === false) {
				const err = json.error ?? {};
				throw new Error(
					`API error${err.code ? " " + err.code : ""}: ${err.message ?? "unknown"}`,
				);
			}
			return json;
		}
		throw new Error(`Request failed: ${(lastError as Error)?.message ?? "unknown"}`);
	}
}

function normalizeNote(raw: any): Note {
	return {
		id: raw?.id != null ? String(raw.id) : String(raw?.note_id ?? ""),
		title: typeof raw?.title === "string" ? raw.title : "",
		content: typeof raw?.content === "string" ? raw.content : "",
		note_type: typeof raw?.note_type === "string" ? raw.note_type : "plain_text",
		created_at: typeof raw?.created_at === "string" ? raw.created_at : "",
		updated_at: typeof raw?.updated_at === "string" ? raw.updated_at : "",
		tags: Array.isArray(raw?.tags) ? raw.tags : [],
		web_page: raw?.web_page
			? {
					url: String(raw.web_page.url ?? ""),
					excerpt: String(raw.web_page.excerpt ?? ""),
				}
			: undefined,
		image_urls: Array.isArray(raw?.image_urls) ? raw.image_urls.map(String) : undefined,
	};
}

export function tagNames(tags: Array<string | NoteTag>): string[] {
	const out: string[] = [];
	for (const t of tags) {
		if (typeof t === "string") {
			if (t) out.push(t);
		} else if (t && typeof t.name === "string" && t.name) {
			out.push(t.name);
		}
	}
	return out;
}

function safeJson(text: string): any {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

// GetNotes uses snowflake-style numeric IDs > Number.MAX_SAFE_INTEGER (2^53-1).
// Native JSON.parse rounds them, which breaks pagination (next_cursor gets
// rounded to the same value every page). Quote the affected numeric fields
// before parsing so they survive as strings.
const BIG_ID_FIELDS = /"(id|note_id|next_cursor)"\s*:\s*(\d{10,})/g;

function parseBigIntSafe(text: string): any {
	if (!text) return null;
	try {
		return JSON.parse(text.replace(BIG_ID_FIELDS, '"$1":"$2"'));
	} catch {
		return safeJson(text);
	}
}

function safeExtractError(response: RequestUrlResponse): string | null {
	try {
		const j = response.json ?? safeJson(response.text);
		if (j?.error?.message) return `API error ${j.error.code ?? ""}: ${j.error.message}`;
		if (typeof j?.message === "string") return `HTTP ${response.status}: ${j.message}`;
	} catch {
		/* fallthrough */
	}
	return `HTTP ${response.status}: ${response.text?.slice(0, 200) ?? ""}`;
}

function sleep(ms: number): Promise<void> {
	return new Promise((r) => setTimeout(r, ms));
}
