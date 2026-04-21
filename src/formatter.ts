import { Note, tagNames } from "./api";

export type RenderedNote = {
	filename: string;
	body: string;
};

export function renderNote(note: Note, syncedAt: string): RenderedNote {
	const filename = buildFilename(note.created_at, note.title, note.id);
	const body = buildBody(note, syncedAt);
	return { filename, body };
}

export function buildFilename(createdAt: string, title: string, id: string): string {
	const base = sanitizeTitle(title);
	const safeId = String(id).replace(/[^\w.-]/g, "");
	const trimmedBase = base.length > 0 ? base.slice(0, 80) : "untitled";
	const datePrefix = extractDatePrefix(createdAt);
	const prefix = datePrefix ? `${datePrefix} ` : "";
	return `${prefix}${trimmedBase}__${safeId}.md`;
}

function extractDatePrefix(iso: string): string {
	if (!iso) return "";
	const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
	return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}

function sanitizeTitle(title: string): string {
	return (title ?? "")
		.replace(/[\r\n\t]+/g, " ")
		.replace(/[\/\\:*?"<>|]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

function buildBody(note: Note, syncedAt: string): string {
	const fm = buildFrontmatter(note, syncedAt);
	const main = buildMain(note);
	return `${fm}\n${main}`.replace(/\s+$/, "") + "\n";
}

function buildFrontmatter(note: Note, syncedAt: string): string {
	const names = tagNames(note.tags);
	const lines: string[] = ["---"];
	lines.push(`id: "${note.id}"`);
	lines.push(`source: getnotes`);
	lines.push(`note_type: ${note.note_type}`);
	if (note.note_type === "link" && note.web_page?.url) {
		lines.push(`url: ${yamlScalar(note.web_page.url)}`);
	}
	if (note.created_at) lines.push(`created: ${yamlScalar(note.created_at)}`);
	if (note.updated_at) lines.push(`modified: ${yamlScalar(note.updated_at)}`);
	lines.push(`synced_at: ${yamlScalar(syncedAt)}`);
	if (names.length > 0) {
		lines.push(`tags: [${names.map(yamlTag).join(", ")}]`);
	} else {
		lines.push(`tags: []`);
	}
	lines.push("---");
	return lines.join("\n");
}

function buildMain(note: Note): string {
	const content = (note.content ?? "").trim();
	if (note.note_type === "link" && note.web_page) {
		const url = note.web_page.url ?? "";
		const excerpt = (note.web_page.excerpt ?? "").trim();
		const callout = [
			`> [!NOTE] ${url}`,
			...excerpt.split(/\r?\n/).map((line) => `> ${line}`),
		].join("\n");
		return content ? `${callout}\n\n${content}` : callout;
	}
	if (note.note_type === "img_text") {
		const urls = note.image_urls ?? [];
		const images = urls.map((u) => `![](${u})`).join("\n");
		if (content && images) return `${content}\n\n${images}`;
		return content || images;
	}
	return content;
}

function yamlScalar(value: string): string {
	if (value === "") return '""';
	if (/^[\w\-+.:/]+$/.test(value) && !/^\d/.test(value)) return value;
	return JSON.stringify(value);
}

function yamlTag(name: string): string {
	if (/^[\w\-\u4e00-\u9fff]+$/.test(name)) return name;
	return JSON.stringify(name);
}

export type ParsedFrontmatter = {
	id?: string;
	modified?: string;
	synced_at?: string;
};

export function parseFrontmatter(fileContent: string): ParsedFrontmatter {
	if (!fileContent.startsWith("---")) return {};
	const end = fileContent.indexOf("\n---", 3);
	if (end < 0) return {};
	const block = fileContent.slice(3, end).replace(/^\r?\n/, "");
	const out: ParsedFrontmatter = {};
	for (const line of block.split(/\r?\n/)) {
		const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/);
		if (!m) continue;
		const key = m[1];
		const raw = m[2].trim();
		if (key !== "id" && key !== "modified" && key !== "synced_at") continue;
		let value = raw;
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		(out as any)[key] = value;
	}
	return out;
}
