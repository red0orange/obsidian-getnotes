import { Notice, TFile, TFolder, normalizePath } from "obsidian";
import { GetNotesApi, Note } from "./api";
import { renderNote, parseFrontmatter } from "./formatter";
import { resolvedBaseUrl } from "./settings";
import type GetNotesPlugin from "./main";

export type SyncMode = "incremental" | "full";

export type SyncResult = {
	mode: SyncMode;
	created: number;
	updated: number;
	skippedLocalEdits: number;
	unchanged: number;
	maxId: string;
};

const FULL_RESYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
const LOCAL_EDIT_TOLERANCE_MS = 2000;

export async function runSync(
	plugin: GetNotesPlugin,
	requestedMode: SyncMode,
): Promise<SyncResult> {
	const s = plugin.settings;
	if (!s.apiKey) {
		throw new Error("API Key is not set. Open plugin settings to configure.");
	}
	const baseUrl = resolvedBaseUrl(s);
	if (!baseUrl) {
		throw new Error("Base URL is not set. Check Environment in settings.");
	}

	const now = Date.now();
	const lastFull = s.lastFullSyncAt ? Date.parse(s.lastFullSyncAt) : NaN;
	const stale = !Number.isFinite(lastFull) || now - lastFull > FULL_RESYNC_INTERVAL_MS;
	const mode: SyncMode = requestedMode === "full" || stale ? "full" : "incremental";

	await ensureFolder(plugin, s.targetFolder);

	const api = new GetNotesApi({ baseUrl, apiKey: s.apiKey, clientId: s.clientId });
	const existing = mode === "full" ? await indexExistingById(plugin, s.targetFolder) : new Map<string, TFile>();

	const result: SyncResult = {
		mode,
		created: 0,
		updated: 0,
		skippedLocalEdits: 0,
		unchanged: 0,
		maxId: s.lastSeenId || "0",
	};

	const sinceId = mode === "full" ? "0" : s.lastSeenId || "0";
	let cursor = sinceId;
	let pageIdx = 0;
	let fetched = 0;

	while (true) {
		if (++pageIdx > 2000) throw new Error("Pagination safety limit exceeded");
		const page = await api.listNotes(cursor, 20);
		fetched += page.notes.length;
		console.log(
			`[GetNotes] page ${pageIdx}: since_id=${cursor} -> ${page.notes.length} notes, ` +
				`has_more=${page.hasMore}, next_cursor=${page.nextCursor}, total=${page.total}`,
		);
		for (const note of page.notes) {
			await applyNote(plugin, note, mode, existing, result);
			if (compareNumericStrings(note.id, result.maxId) > 0) {
				result.maxId = note.id;
			}
		}
		if (!page.hasMore) break;
		if (!page.nextCursor || page.nextCursor === cursor) {
			console.warn(
				`[GetNotes] has_more=true but next_cursor=${page.nextCursor} (cursor was ${cursor}); stopping`,
			);
			break;
		}
		cursor = page.nextCursor;
		await sleep(200);
	}
	console.log(`[GetNotes] sync done: ${fetched} notes fetched across ${pageIdx} pages`);

	s.lastSeenId = result.maxId || s.lastSeenId || "0";
	if (mode === "full") s.lastFullSyncAt = new Date().toISOString();
	s.lastSyncStatus = formatStatus(result);
	await plugin.saveSettings();
	return result;
}

async function applyNote(
	plugin: GetNotesPlugin,
	note: Note,
	mode: SyncMode,
	existing: Map<string, TFile>,
	result: SyncResult,
): Promise<void> {
	const folder = plugin.settings.targetFolder;
	const syncedAt = new Date().toISOString();
	const rendered = renderNote(note, syncedAt);
	const targetPath = normalizePath(`${folder}/${rendered.filename}`);

	let existingFile: TFile | null = null;
	if (mode === "full") {
		existingFile = existing.get(note.id) ?? null;
	}
	if (!existingFile) {
		const abs = plugin.app.vault.getAbstractFileByPath(targetPath);
		if (abs instanceof TFile) existingFile = abs;
	}

	if (!existingFile) {
		await plugin.app.vault.create(targetPath, rendered.body);
		result.created++;
		return;
	}

	const currentContent = await plugin.app.vault.read(existingFile);
	const fm = parseFrontmatter(currentContent);
	const syncedAtMs = fm.synced_at ? Date.parse(fm.synced_at) : NaN;
	const mtime = existingFile.stat.mtime;
	const userEdited =
		Number.isFinite(syncedAtMs) && mtime - syncedAtMs > LOCAL_EDIT_TOLERANCE_MS;

	if (userEdited) {
		result.skippedLocalEdits++;
		return;
	}

	const remoteMs = note.updated_at ? Date.parse(note.updated_at) : NaN;
	const localMs = fm.modified ? Date.parse(fm.modified) : NaN;
	const remoteIsNewer =
		Number.isFinite(remoteMs) && (!Number.isFinite(localMs) || remoteMs > localMs);

	if (!remoteIsNewer) {
		result.unchanged++;
		return;
	}

	// Re-render with syncedAt preserved only if body would be identical; else bump it.
	const freshlyRendered = renderNote(note, new Date().toISOString());
	const desiredPath = normalizePath(`${folder}/${freshlyRendered.filename}`);

	if (existingFile.path !== desiredPath) {
		await plugin.app.fileManager.renameFile(existingFile, desiredPath);
	}
	if (freshlyRendered.body !== currentContent) {
		await plugin.app.vault.modify(existingFile, freshlyRendered.body);
		result.updated++;
	} else {
		result.unchanged++;
	}
}

async function ensureFolder(plugin: GetNotesPlugin, path: string): Promise<void> {
	const normalized = normalizePath(path);
	const existing = plugin.app.vault.getAbstractFileByPath(normalized);
	if (existing instanceof TFolder) return;
	if (existing) throw new Error(`Target path exists and is not a folder: ${normalized}`);
	await plugin.app.vault.createFolder(normalized);
}

async function indexExistingById(
	plugin: GetNotesPlugin,
	folder: string,
): Promise<Map<string, TFile>> {
	const out = new Map<string, TFile>();
	const normalized = normalizePath(folder);
	const abs = plugin.app.vault.getAbstractFileByPath(normalized);
	if (!(abs instanceof TFolder)) return out;
	const stack: TFolder[] = [abs];
	while (stack.length) {
		const f = stack.pop()!;
		for (const child of f.children) {
			if (child instanceof TFolder) stack.push(child);
			else if (child instanceof TFile && child.extension === "md") {
				const content = await plugin.app.vault.cachedRead(child);
				const fm = parseFrontmatter(content);
				if (fm.id) out.set(fm.id, child);
			}
		}
	}
	return out;
}

function formatStatus(r: SyncResult): string {
	const parts = [
		`${r.created} new`,
		`${r.updated} updated`,
		`${r.unchanged} unchanged`,
	];
	if (r.skippedLocalEdits > 0) parts.push(`${r.skippedLocalEdits} skipped (local edits)`);
	return `[${r.mode}] ` + parts.join(", ");
}

function compareNumericStrings(a: string, b: string): number {
	const aClean = (a ?? "").replace(/^0+/, "") || "0";
	const bClean = (b ?? "").replace(/^0+/, "") || "0";
	if (aClean.length !== bClean.length) return aClean.length - bClean.length;
	if (aClean < bClean) return -1;
	if (aClean > bClean) return 1;
	return 0;
}

export function notifyResult(result: SyncResult): void {
	new Notice(`GetNotes: ${formatStatus(result)}`, 5000);
}

function sleep(ms: number): Promise<void> {
	return new Promise((r) => setTimeout(r, ms));
}
