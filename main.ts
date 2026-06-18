import {
	App,
	Editor,
	MarkdownView,
	Menu,
	Modal,
	Notice,
	Plugin,
	PluginSettingTab,
	Setting,
	TFile,
	TAbstractFile,
} from "obsidian";
import { marked, type Token } from "marked";
import { jsPDF } from "jspdf";
import * as fs from "fs";
import * as path from "path";

// ─── Settings ────────────────────────────────────────────────────────────────

interface SupernoteExportSettings {
	supernoteFolder: string;
	openAfterExport: boolean;
	includeYamlFrontmatter: boolean;
}

const DEFAULT_SETTINGS: SupernoteExportSettings = {
	supernoteFolder: "",
	openAfterExport: false,
	includeYamlFrontmatter: false,
};

// ─── PDF Generator ───────────────────────────────────────────────────────────

/**
 * Strips YAML frontmatter block from markdown content.
 */
function stripFrontmatter(content: string): string {
	return content.replace(/^---[\s\S]*?---\n?/, "");
}

/**
 * Converts markdown text to a PDF buffer using jsPDF.
 * Renders plain readable text — no theme styling.
 */
async function markdownToPdf(markdownContent: string): Promise<Uint8Array> {
	// Parse markdown to an array of tokens for line-by-line rendering
	const tokens = marked.lexer(markdownContent);

	const doc = new jsPDF({
		orientation: "portrait",
		unit: "mm",
		format: "a4",
	});

	const pageWidth = doc.internal.pageSize.getWidth();
	const pageHeight = doc.internal.pageSize.getHeight();
	const marginLeft = 20;
	const marginRight = 20;
	const marginTop = 20;
	const marginBottom = 20;
	const contentWidth = pageWidth - marginLeft - marginRight;

	let y = marginTop;

	function checkNewPage(neededHeight: number) {
		if (y + neededHeight > pageHeight - marginBottom) {
			doc.addPage();
			y = marginTop;
		}
	}

	function addWrappedText(
		text: string,
		fontSize: number,
		fontStyle: "normal" | "bold" | "italic",
		lineHeightMm: number,
		extraSpacingAfter: number = 2
	) {
		doc.setFontSize(fontSize);
		doc.setFont("helvetica", fontStyle);
		const lines = doc.splitTextToSize(text, contentWidth);
		for (const line of lines) {
			checkNewPage(lineHeightMm);
			doc.text(line, marginLeft, y);
			y += lineHeightMm;
		}
		y += extraSpacingAfter;
	}

	function renderToken(token: Token) {
		switch (token.type) {
			case "heading": {
				const sizes: Record<number, number> = { 1: 20, 2: 16, 3: 14, 4: 12, 5: 11, 6: 10 };
				const size = sizes[token.depth] ?? 12;
				const lineH = size * 0.45;
				checkNewPage(lineH + 6);
				y += 3; // space before heading
				addWrappedText(token.text, size, "bold", lineH, 3);
				break;
			}
			case "paragraph": {
				// Strip inline markdown for plain rendering
				const plain = token.text.replace(/\*\*(.*?)\*\*/g, "$1")
					.replace(/\*(.*?)\*/g, "$1")
					.replace(/`(.*?)`/g, "$1")
					.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, link, alias) => alias ?? link)
					.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
				addWrappedText(plain, 11, "normal", 5.5, 3);
				break;
			}
			case "list": {
				for (const item of token.items) {
					const bullet = token.ordered ? "" : "• "; // numbered handled below
					const plain = item.text.replace(/\*\*(.*?)\*\*/g, "$1")
						.replace(/\*(.*?)\*/g, "$1")
						.replace(/`(.*?)`/g, "$1")
						.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, link, alias) => alias ?? link)
						.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
					doc.setFontSize(11);
					doc.setFont("helvetica", "normal");
					const lines = doc.splitTextToSize(bullet + plain, contentWidth - 6);
					for (let i = 0; i < lines.length; i++) {
						checkNewPage(5.5);
						doc.text(lines[i], marginLeft + (i === 0 ? 0 : 4), y);
						y += 5.5;
					}
				}
				y += 2;
				break;
			}
			case "blockquote": {
				doc.setFontSize(11);
				doc.setFont("helvetica", "italic");
				// Draw left border line
				const quoteText = token.text.replace(/\n/g, " ");
				const lines = doc.splitTextToSize(quoteText, contentWidth - 8);
				const blockHeight = lines.length * 5.5 + 4;
				checkNewPage(blockHeight);
				doc.setDrawColor(180, 180, 180);
				doc.setLineWidth(0.8);
				doc.line(marginLeft, y - 1, marginLeft, y + blockHeight - 4);
				for (const line of lines) {
					doc.text(line, marginLeft + 5, y);
					y += 5.5;
				}
				y += 4;
				break;
			}
			case "code": {
				doc.setFontSize(9.5);
				doc.setFont("courier", "normal");
				const lines = doc.splitTextToSize(token.text, contentWidth - 8);
				const blockHeight = lines.length * 4.8 + 6;
				checkNewPage(blockHeight);
				// Background rect
				doc.setFillColor(245, 245, 245);
				doc.rect(marginLeft, y - 3, contentWidth, blockHeight, "F");
				for (const line of lines) {
					doc.text(line, marginLeft + 3, y);
					y += 4.8;
				}
				y += 5;
				break;
			}
			case "hr": {
				checkNewPage(8);
				y += 2;
				doc.setDrawColor(200, 200, 200);
				doc.setLineWidth(0.3);
				doc.line(marginLeft, y, pageWidth - marginRight, y);
				y += 6;
				break;
			}
			case "space": {
				y += 3;
				break;
			}
			default:
				break;
		}
	}

	for (const token of tokens) {
		renderToken(token);
	}

	return doc.output("arraybuffer") as unknown as Uint8Array;
}

// ─── Confirmation Modal ───────────────────────────────────────────────────────

class ResendModal extends Modal {
	private date: string;
	private onConfirm: () => void;

	constructor(app: App, date: string, onConfirm: () => void) {
		super(app);
		this.date = date;
		this.onConfirm = onConfirm;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.createEl("h3", { text: "Already sent to Supernote" });
		contentEl.createEl("p", {
			text: `This note was previously sent on ${this.date}. Send again and overwrite the PDF on Supernote?`,
		});

		const buttonRow = contentEl.createDiv({ cls: "modal-button-container" });

		const cancelBtn = buttonRow.createEl("button", { text: "Cancel" });
		cancelBtn.addEventListener("click", () => this.close());

		const confirmBtn = buttonRow.createEl("button", { text: "Send again", cls: "mod-cta" });
		confirmBtn.addEventListener("click", () => {
			this.close();
			this.onConfirm();
		});
	}

	onClose() {
		this.contentEl.empty();
	}
}

// ─── Frontmatter helpers ──────────────────────────────────────────────────────

const SENT_PROP = "sent_to_supernote";

/**
 * Returns the value of `sent_to_supernote` from frontmatter, or null if absent.
 */
function getSentDate(app: App, file: TFile): string | null {
	const cache = app.metadataCache.getFileCache(file);
	const val = cache?.frontmatter?.[SENT_PROP];
	return val ? String(val) : null;
}

/**
 * Writes or updates the `sent_to_supernote` frontmatter property using
 * Obsidian's vault API so it shows up correctly in Properties.
 */
async function markAsSent(app: App, file: TFile, date: string): Promise<void> {
	await app.fileManager.processFrontMatter(file, (fm) => {
		fm[SENT_PROP] = date;
	});
}

// ─── Main Plugin ─────────────────────────────────────────────────────────────

export default class SupernoteExportPlugin extends Plugin {
	settings: SupernoteExportSettings;

	async onload() {
		await this.loadSettings();

		// Settings tab
		this.addSettingTab(new SupernoteSettingTab(this.app, this));

		// ── Command palette ──────────────────────────────────────────────────
		this.addCommand({
			id: "export-to-supernote",
			name: "Send to Supernote",
			checkCallback: (checking: boolean) => {
				const file = this.app.workspace.getActiveFile();
				if (file && file.extension === "md") {
					if (!checking) this.exportFile(file);
					return true;
				}
				return false;
			},
		});

		// ── Editor three-dot menu ────────────────────────────────────────────
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu: Menu, _editor: Editor, view: MarkdownView) => {
				if (view.file) {
					const sentDate = getSentDate(this.app, view.file);
					menu.addItem((item) => {
						item
							.setTitle(sentDate ? `Re-send to Supernote` : "Send to Supernote")
							.setIcon("send")
							.onClick(() => this.exportFile(view.file!));
					});
				}
			})
		);

		// ── File explorer right-click menu ───────────────────────────────────
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile) => {
				if (file instanceof TFile && file.extension === "md") {
					const sentDate = getSentDate(this.app, file);
					menu.addItem((item) => {
						item
							.setTitle(sentDate ? `Re-send to Supernote` : "Send to Supernote")
							.setIcon("send")
							.onClick(() => this.exportFile(file));
					});
				}
			})
		);
	}

	onunload() {}

	// ── Core export function ─────────────────────────────────────────────────

	async exportFile(file: TFile) {
		// Validate settings
		if (!this.settings.supernoteFolder || this.settings.supernoteFolder.trim() === "") {
			new Notice("⚠️ Send to Supernote: Please set your Supernote folder path in plugin settings.", 5000);
			return;
		}

		const destDir = this.settings.supernoteFolder.trim();

		if (!fs.existsSync(destDir)) {
			new Notice(`⚠️ Send to Supernote: Folder not found:\n${destDir}`, 6000);
			return;
		}

		// Check if already sent — prompt for confirmation if so
		const sentDate = getSentDate(this.app, file);
		if (sentDate) {
			new ResendModal(this.app, sentDate, () => this.doExport(file, destDir)).open();
			return;
		}

		await this.doExport(file, destDir);
	}

	private async doExport(file: TFile, destDir: string) {
		try {
			// Read note content
			let content = await this.app.vault.read(file);

			if (!this.settings.includeYamlFrontmatter) {
				content = stripFrontmatter(content);
			}

			new Notice(`Exporting "${file.basename}" to Supernote…`);

			// Generate PDF
			const pdfBytes = await markdownToPdf(content);

			// Write to Supernote folder
			const outputFilename = file.basename + ".pdf";
			const outputPath = path.join(destDir, outputFilename);

			fs.writeFileSync(outputPath, Buffer.from(pdfBytes));

			// Record the export date in frontmatter
			const today = new Date().toISOString().split("T")[0];
			await markAsSent(this.app, file, today);

			new Notice(`✅ Saved to Supernote:\n${outputFilename}`, 5000);
		} catch (err) {
			console.error("[Send to Supernote] Export failed:", err);
			new Notice(`❌ Export failed: ${err instanceof Error ? err.message : String(err)}`, 7000);
		}
	}

	// ── Settings persistence ─────────────────────────────────────────────────

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}

// ─── Settings Tab ─────────────────────────────────────────────────────────────

class SupernoteSettingTab extends PluginSettingTab {
	plugin: SupernoteExportPlugin;

	constructor(app: App, plugin: SupernoteExportPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl("h2", { text: "Send to Supernote" });

		new Setting(containerEl)
			.setName("Supernote sync folder")
			.setDesc(
				"Full path to your locally-synced Supernote folder. " +
				"Exported PDFs will be placed here and picked up automatically by Supernote's sync client. " +
				"Example: /Users/yourname/Supernote/Document/Obsidian"
			)
			.addText((text) =>
				text
					.setPlaceholder("/path/to/your/Supernote/folder")
					.setValue(this.plugin.settings.supernoteFolder)
					.onChange(async (value) => {
						this.plugin.settings.supernoteFolder = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Include YAML frontmatter")
			.setDesc("When enabled, the YAML frontmatter block is included in the exported PDF. Off by default for cleaner output.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.includeYamlFrontmatter)
					.onChange(async (value) => {
						this.plugin.settings.includeYamlFrontmatter = value;
						await this.plugin.saveSettings();
					})
			);
	}
}
