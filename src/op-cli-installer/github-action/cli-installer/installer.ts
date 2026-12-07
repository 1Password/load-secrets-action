import os from "os";

import { LinuxInstaller } from "./linux";
import { MacOsInstaller } from "./macos";
import { WindowsInstaller } from "./windows";

export interface Installer {
	installCli(): Promise<void>;
}

export const newCliInstaller = (
	version: string,
	shouldVerifySignature = true,
): Installer => {
	const platform = os.platform();
	switch (platform) {
		case "linux":
			return new LinuxInstaller(version, shouldVerifySignature);
		case "darwin":
			return new MacOsInstaller(version, shouldVerifySignature);
		case "win32":
			return new WindowsInstaller(version, shouldVerifySignature);
		default:
			throw new Error(`Unsupported platform: ${platform}`);
	}
};
