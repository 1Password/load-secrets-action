import * as fs from "fs";
import * as path from "path";

import * as core from "@actions/core";
import * as tc from "@actions/tool-cache";

import {
	CliInstaller,
	cliUrlBuilder,
	type SupportedPlatform,
} from "./cli-installer";
import type { Installer } from "./installer";
import { verifyAuthenticodeSignature } from "./windows-signature";

export class WindowsInstaller extends CliInstaller implements Installer {
	private readonly platform: SupportedPlatform = "win32"; // Node.js platform identifier for Windows

	public async installCli(): Promise<void> {
		const urlBuilder = cliUrlBuilder[this.platform];
		await this.install(urlBuilder(this.version, this.getDownloadArch()));
	}

	// 1Password doesn't publish a Windows ARM64 build of the CLI. Windows on ARM
	// can run x64 programs through emulation, so use the amd64 build instead.
	private getDownloadArch(): string {
		if (this.arch === "arm64") {
			core.info(
				"No Windows ARM64 build of the 1Password CLI is available, using the amd64 build instead",
			);
			return "amd64";
		}

		return this.arch;
	}

	// Windows PowerShell's Expand-Archive requires files to have a .zip extension.
	// tc.downloadTool saves to a UUID filename with no extension, so we rename it.
	public override async install(url: string): Promise<void> {
		console.info(`Downloading 1Password CLI from: ${url}`);
		const downloadPath = await tc.downloadTool(url);
		const zipPath = `${downloadPath}.zip`;
		fs.renameSync(downloadPath, zipPath);
		console.info("Installing 1Password CLI");
		const extractedPath = await tc.extractZip(zipPath);

		await this.verifySignature(async () =>
			verifyAuthenticodeSignature(path.join(extractedPath, "op.exe")),
		);

		core.addPath(extractedPath);
		core.info("1Password CLI installed");
	}
}
