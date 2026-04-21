import { Notice, Plugin } from "obsidian";
import {
	DEFAULT_SETTINGS,
	GetNotesSettings,
	GetNotesSettingTab,
} from "./settings";
import { runSync, SyncMode, notifyResult } from "./sync";

export default class GetNotesPlugin extends Plugin {
	settings: GetNotesSettings = DEFAULT_SETTINGS;
	private autoSyncTimer: number | null = null;
	private syncing = false;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.addSettingTab(new GetNotesSettingTab(this.app, this));

		this.addRibbonIcon("cloud-download", "GetNotes: Sync now", () => {
			this.triggerSync("incremental");
		});

		this.addCommand({
			id: "getnotes-sync-now",
			name: "Sync now (incremental)",
			callback: () => this.triggerSync("incremental"),
		});

		this.addCommand({
			id: "getnotes-full-resync",
			name: "Full resync",
			callback: () => this.triggerSync("full"),
		});

		this.reconfigureAutoSync();
	}

	onunload(): void {
		this.clearAutoSync();
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			await this.loadData(),
		);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	reconfigureAutoSync(): void {
		this.clearAutoSync();
		const minutes = this.settings.autoSyncMinutes;
		if (!minutes || minutes <= 0) return;
		const intervalMs = minutes * 60 * 1000;
		this.autoSyncTimer = window.setInterval(() => {
			this.triggerSync("incremental", { silent: true });
		}, intervalMs);
	}

	private clearAutoSync(): void {
		if (this.autoSyncTimer != null) {
			window.clearInterval(this.autoSyncTimer);
			this.autoSyncTimer = null;
		}
	}

	async triggerSync(
		mode: SyncMode,
		opts: { silent?: boolean } = {},
	): Promise<void> {
		if (this.syncing) {
			if (!opts.silent) new Notice("GetNotes: sync already in progress", 3000);
			return;
		}
		this.syncing = true;
		try {
			if (!opts.silent) new Notice(`GetNotes: syncing (${mode})…`, 2000);
			const result = await runSync(this, mode);
			notifyResult(result);
		} catch (e) {
			const msg = (e as Error).message ?? String(e);
			this.settings.lastSyncStatus = `error: ${msg}`;
			await this.saveSettings();
			new Notice(`GetNotes sync failed: ${msg}`, 7000);
			console.error("GetNotes sync error:", e);
		} finally {
			this.syncing = false;
		}
	}
}
