import { App, PluginSettingTab, Setting, Notice } from "obsidian";
import type GetNotesPlugin from "./main";

export const GETNOTES_BASE_URL = "https://openapi.biji.com";

export interface GetNotesSettings {
	apiKey: string;
	clientId: string;
	targetFolder: string;
	autoSyncMinutes: number;
	lastSeenId: string;
	lastFullSyncAt: string;
	lastSyncStatus: string;
}

export const DEFAULT_SETTINGS: GetNotesSettings = {
	apiKey: "",
	clientId: "getnote-cli",
	targetFolder: "3-Resources/GetNotes",
	autoSyncMinutes: 0,
	lastSeenId: "0",
	lastFullSyncAt: "",
	lastSyncStatus: "",
};

export function resolvedBaseUrl(_settings: GetNotesSettings): string {
	return GETNOTES_BASE_URL;
}

export class GetNotesSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private plugin: GetNotesPlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const s = this.plugin.settings;

		new Setting(containerEl)
			.setName("Client ID")
			.setDesc("Sent as X-Client-ID header.")
			.addText((t) =>
				t
					.setPlaceholder("getnote-cli")
					.setValue(s.clientId)
					.onChange(async (v) => {
						s.clientId = v.trim() || "getnote-cli";
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("API Key")
			.setDesc("Paste your GetNotes API key (gk_live_…).")
			.addText((t) => {
				t.inputEl.type = "password";
				t.setPlaceholder("gk_live_...")
					.setValue(s.apiKey)
					.onChange(async (v) => {
						s.apiKey = v.trim();
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName("Target folder")
			.setDesc("Vault-relative folder for synced notes. Created if missing.")
			.addText((t) =>
				t
					.setPlaceholder("3-Resources/GetNotes")
					.setValue(s.targetFolder)
					.onChange(async (v) => {
						s.targetFolder = v.trim().replace(/^\/+|\/+$/g, "") || "3-Resources/GetNotes";
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Auto-sync interval (minutes)")
			.setDesc("0 disables auto-sync. Triggers incremental sync only.")
			.addText((t) => {
				t.inputEl.type = "number";
				t.inputEl.min = "0";
				t.setValue(String(s.autoSyncMinutes)).onChange(async (v) => {
					const n = parseInt(v, 10);
					s.autoSyncMinutes = Number.isFinite(n) && n >= 0 ? n : 0;
					await this.plugin.saveSettings();
					this.plugin.reconfigureAutoSync();
				});
			});

		new Setting(containerEl)
			.setName("Sync now")
			.setDesc("Run an incremental sync immediately.")
			.addButton((b) =>
				b
					.setButtonText("Sync now")
					.setCta()
					.onClick(async () => {
						await this.plugin.triggerSync("incremental");
						this.display();
					}),
			)
			.addButton((b) =>
				b.setButtonText("Full resync").onClick(async () => {
					await this.plugin.triggerSync("full");
					this.display();
				}),
			);

		const status = containerEl.createEl("div", { cls: "setting-item-description" });
		status.style.paddingLeft = "18px";
		status.style.paddingTop = "4px";
		const last = s.lastFullSyncAt ? new Date(s.lastFullSyncAt).toLocaleString() : "never";
		status.setText(
			`Last full sync: ${last}${s.lastSyncStatus ? " — " + s.lastSyncStatus : ""}`,
		);

		const hint = containerEl.createEl("div", { cls: "setting-item-description" });
		hint.style.paddingLeft = "18px";
		hint.style.paddingTop = "8px";
		hint.setText(
			"Tip: rename a synced file to remove the __<id> suffix if you want to take it over — it won't be overwritten again.",
		);

		if (!s.apiKey) new Notice("GetNotes: API Key is empty", 2000);
	}
}
